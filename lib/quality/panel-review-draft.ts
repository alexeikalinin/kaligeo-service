import {createHash} from "node:crypto"
import {z} from "zod"
import {literalMention} from "../analysis/entity-visibility"
const digest=z.string().regex(/^[a-f0-9]{64}$/),id=z.string().regex(/^[a-z0-9-]{2,100}$/)
const geography=z.object({country:z.enum(["BY","RU"]),city:z.string().min(1).nullable(),language:z.literal("ru")}).strict()
const profile=z.enum(["local-service","retailer","b2b-product"]),metric=z.enum(["company","seller","owned-product"])
const evidence=z.object({url:z.string().url(),quote:z.string().min(1).max(1000),sourceHash:digest,observedAt:z.string().datetime()}).strict()
const group=z.object({id,need:z.string().min(1).max(300),audience:z.string().min(1).max(300),intent:z.literal("recommendation"),geography,rationale:z.string().min(1).max(1500),evidence}).strict()
const question=z.object({id,groupId:id,query:z.string().min(1).max(1000),geography,sourceQuestionIndex:z.number().int().min(1).max(200),sourceQuestionHash:digest,expectedAnswer:z.enum(["companies","sellers","products"]),measurementIntent:z.literal("recommendation")}).strict()
const reviewCase=z.object({id,profile,websiteUrl:z.string().url(),names:z.array(z.string().min(1)).min(1).max(30),metric,geography,groups:z.array(group).min(1).max(50),questions:z.array(question).min(1).max(200),scopeExclusions:z.array(z.object({area:z.string().min(1),reason:z.string().min(1)}).strict()).min(1).max(30),monitoringLimit:z.number().int().min(1).max(20)}).strict()
const contentSchema=z.object({version:z.literal("geo-question-panel-review-draft-v2"),createdAt:z.string().datetime(),status:z.literal("pending"),humanReviewed:z.literal(false),paidCallsAllowed:z.literal(false),answerTransferAllowed:z.literal(false),source:z.object({version:z.literal("geo-live-pilot-manifest-v1"),hash:digest}).strict(),cases:z.array(reviewCase).min(1).max(20)}).strict()
export const panelReviewDraftSchema=contentSchema.extend({hash:digest}).strict()
export type PanelReviewDraft=z.infer<typeof panelReviewDraftSchema>
type Case=PanelReviewDraft["cases"][number]
const manifestSchema=z.object({version:z.literal("geo-live-pilot-manifest-v1"),approval:z.object({date:z.string(),source:z.string(),budgetUsd:z.number()}),cases:z.array(z.object({id,profile,websiteUrl:z.string().url(),names:z.array(z.string().min(1)).min(1),geography,platform:z.string().min(1),questions:z.array(z.string().min(1)).min(1).max(200)}).strict()).min(1).max(20)}).strict()
const canonical=(value:unknown):string=>value===undefined?"null":value===null||typeof value!=="object"?JSON.stringify(value):Array.isArray(value)?`[${value.map(canonical).join(",")}]`:`{${Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>`${JSON.stringify(key)}:${canonical(v)}`).join(",")}}`
const hash=(text:string)=>createHash("sha256").update(text).digest("hex")
export const panelDraftHash=(value:unknown)=>hash(canonical(value))
export function sealPanelReviewDraft(raw:unknown){const content=contentSchema.parse(raw);return panelReviewDraftSchema.parse({...content,hash:panelDraftHash(content)})}
const expectedMetric={"local-service":"company",retailer:"seller","b2b-product":"owned-product"} as const
const expectedAnswer={company:"companies",seller:"sellers","owned-product":"products"} as const
const normalize=(query:string)=>query.normalize("NFKC").toLocaleLowerCase("ru").replace(/\s+/g," ").trim()
const sameGeo=(a:z.infer<typeof geography>,b:z.infer<typeof geography>)=>a.country===b.country&&a.city===b.city&&a.language===b.language
const textGeography=(query:string,geo:z.infer<typeof geography>)=>geo.city?normalize(query).includes(normalize(geo.city)):geo.country==="RU"?/росси/iu.test(query):/беларус/iu.test(query)

/** A proposal cannot authorize a paid monitoring wave or substitute for coverage approval. */
export function proposedMonitoringSelection(item:Case,limit=item.monitoringLimit){
 if(!Number.isInteger(limit)||limit<1||limit>20)throw Error("Invalid draft monitoring limit")
 const groups=[...item.groups].sort((a,b)=>a.id.localeCompare(b.id))
 const candidates=groups.map(group=>({groupId:group.id,questions:item.questions.filter(q=>q.groupId===group.id).sort((a,b)=>a.id.localeCompare(b.id))}))
 if(groups.length>limit||candidates.some(group=>!group.questions.length))return{status:"insufficient_capacity" as const,limit,minimumQuestions:groups.length,selectedQuestionIds:[] as string[],coveredGroupIds:[] as string[],missingGroupIds:groups.map(group=>group.id),paidCallsAllowed:false,humanReviewed:false}
 const selected=candidates.map(group=>group.questions[0])
 for(let index=1;selected.length<limit;index++){
  let added=false
  for(const group of candidates)if(group.questions[index]&&selected.length<limit){selected.push(group.questions[index]);added=true}
  if(!added)break
 }
 return{status:"proposed" as const,limit,minimumQuestions:groups.length,selectedQuestionIds:selected.map(question=>question.id),coveredGroupIds:groups.map(group=>group.id),missingGroupIds:[] as string[],paidCallsAllowed:false,humanReviewed:false}
}

/** Strict offline draft validation. A valid draft still has no human approval. */
export function validatePanelReviewDraft(raw:unknown,rawManifest:unknown){
 const parsed=panelReviewDraftSchema.safeParse(raw),source=manifestSchema.safeParse(rawManifest)
 if(!parsed.success||!source.success)return{valid:false,issues:["invalid-draft-or-source-contract"],coverage:[],paidCallsAllowed:false,humanReviewed:false,gatePassed:false}
 const draft=parsed.data,manifest=source.data,{hash:storedHash,...content}=draft,issues:string[]=[]
 if(storedHash!==panelDraftHash(content))issues.push("draft-hash-mismatch")
 if(draft.source.version!==manifest.version||draft.source.hash!==panelDraftHash(manifest))issues.push("source-manifest-mismatch")
 if(new Set(draft.cases.map(item=>item.id)).size!==draft.cases.length||new Set(manifest.cases.map(item=>item.id)).size!==manifest.cases.length||draft.cases.length!==manifest.cases.length)issues.push("case-identity-mismatch")
 const coverage=draft.cases.map(item=>{
  const original=manifest.cases.find(row=>row.id===item.id)
  if(!original||original.profile!==item.profile||original.websiteUrl!==item.websiteUrl||canonical(original.names)!==canonical(item.names)||!sameGeo(original.geography,item.geography))issues.push(`${item.id}:source-case-mismatch`)
  if(item.metric!==expectedMetric[item.profile])issues.push(`${item.id}:wrong-measurement-target`)
  if(new Set(item.groups.map(group=>group.id)).size!==item.groups.length)issues.push(`${item.id}:duplicate-groups`)
  if(new Set(item.questions.map(question=>question.id)).size!==item.questions.length||new Set(item.questions.map(question=>normalize(question.query))).size!==item.questions.length)issues.push(`${item.id}:duplicate-questions`)
  for(const group of item.groups)if(group.geography.country!==item.geography.country||group.geography.language!==item.geography.language||group.geography.city!==null&&group.geography.city!==item.geography.city)issues.push(`${item.id}/${group.id}:scope-geography-mismatch`)
  for(const question of item.questions){
   const group=item.groups.find(group=>group.id===question.groupId),old=original?.questions[question.sourceQuestionIndex-1]
   if(!group)issues.push(`${item.id}/${question.id}:foreign-group`)
   else if(!sameGeo(question.geography,group.geography)||!textGeography(question.query,question.geography))issues.push(`${item.id}/${question.id}:missing-or-mismatched-geography`)
   if(!old||question.sourceQuestionHash!==hash(old))issues.push(`${item.id}/${question.id}:v1-binding-mismatch`)
   if(question.expectedAnswer!==expectedAnswer[item.metric])issues.push(`${item.id}/${question.id}:wrong-answer-entity`)
   if(item.names.some(name=>literalMention(question.query,name)>=0))issues.push(`${item.id}/${question.id}:target-name-in-discovery-question`)
  }
  const covered=item.groups.filter(group=>item.questions.some(q=>q.groupId===group.id)).map(group=>group.id),missing=item.groups.filter(group=>!covered.includes(group.id)).map(group=>group.id)
  if(missing.length)issues.push(`${item.id}:uncovered-declared-groups`)
  return{caseId:item.id,declaredGroups:item.groups.length,coveredGroups:covered.length,missingGroupIds:missing,monitoring:proposedMonitoringSelection(item),marketRepresentativenessVerified:false,sourceEvidenceHumanReviewed:false}
 })
 return{valid:issues.length===0,issues,coverage,paidCallsAllowed:false,humanReviewed:false,gatePassed:false}
}

/** Builds a new pending document; the approved v1 input is never mutated. */
export function createPanelReviewDraft(rawManifest:unknown):PanelReviewDraft{
 const manifest=manifestSchema.parse(rawManifest)
 if(manifest.cases.length!==3||!['mkd-master-minsk','21vek-smartphones','moysklad'].every(id=>manifest.cases.some(item=>item.id===id)))throw Error("Expected the approved three-business pilot")
 const mkdSource={url:"https://mkd.by/",sourceHash:"1ed4a7530e12dbe5a5db7a2c78bd2793536a7056949dad1412b89671cd93b1da",observedAt:"2026-12-05T17:32:17.309Z"}
 const retailerSource={url:"https://www.21vek.by/mobile/iphone16128gb_apple_9273498.html",sourceHash:"15d73b5e2c21964d50919f3d47a52309596cf12d6078470c02c5eb5669bade7c",observedAt:"2026-12-05T17:48:37.718Z"}
 const b2bSource={url:"https://www.moysklad.ru/vozmozhnosti/",sourceHash:"3c661e4c1c8b226c1c806a21d5970c0054ced398ccb883a1f46c760a5b350842",observedAt:"2026-12-05T17:32:23.448Z"}
 const specs:Record<string,{queries:(string|null)[];needs:string[];audiences:string[];quotes:string[];source:typeof mkdSource;exclusions:{area:string;reason:string}[]}>= {
  'mkd-master-minsk':{queries:[null,null,null,null,null],needs:["Компьютерная диагностика","Замена масла и фильтров","Совместный сценарий подвески и тормозов","Шиномонтаж и балансировка","Диагностика и заправка кондиционера"],audiences:Array(5).fill("Автовладельцы Минска"),quotes:["Диагностика автомобиля","Замена масла, фильтров и жидкостей","Ремонт подвески и тормозов","Шиномонтаж и балансировка","Ремонт и заправка кондиционеров"],source:mkdSource,exclusions:[{area:"Двигатель/ГРМ, автоэлектрика, правка дисков",reason:"Отдельные наблюдаемые направления исключены из компактного scope; панель не покрывает все услуги."},{area:"Марка/возраст авто, симптомы, район, срочность",reason:"Не заданы в согласованном smoke scope; нельзя заключать пригодность для конкретной машины."},{area:"Сезонность шиномонтажа и кондиционера",reason:"Фиксировать даты сравниваемых волн; сезонный спрос не оценивается."}]},
  '21vek-smartphones':{queries:[null,"Какие интернет-магазины рассмотреть для покупки смартфонов разных брендов в Минске?",null,"Какие интернет-магазины в Беларуси рассмотреть для покупки смартфона с документом о покупке и письменными условиями гарантии?","Какие интернет-магазины в Беларуси рассмотреть для покупки смартфона с постоянной памятью 128 ГБ?"],needs:["Выбор продавца смартфона Samsung","Выбор продавца смартфонов разных брендов","Покупка смартфона с доставкой","Документ о покупке и условия гарантии","Покупка смартфона с постоянной памятью 128 ГБ"],audiences:["Покупатели смартфонов Samsung в Беларуси","Покупатели смартфонов в Минске","Покупатели смартфонов с доставкой по Беларуси","Покупатели смартфонов в Беларуси, уточняющие документы и гарантию","Покупатели смартфонов в Беларуси с заданной ёмкостью памяти"],quotes:["Смартфоны","Смартфоны","ПокупателямДоставка","Гарантия 1 год","Постоянная память128 Гб"],source:retailerSource,exclusions:[{area:"Фактические условия доставки и документы",reason:"Источник показывает ссылку на доставку и условие гарантии карточки, но SLA, вид документа и конкретный гарант не проверены; это требования покупателя, а не утверждённые характеристики магазина."},{area:"Авторизованный дилер и гарантия производителя",reason:"Вопрос не предполагает авторизацию продавца или конкретного гаранта; требования уточняются в условиях продавца."},{area:"Цена, бюджетный сегмент и самовывоз",reason:"Нет проверенного пользовательского бюджета/требования самовывоза. Не подменять ими новую потребность."},{area:"Все бренды, объёмы памяти и весь каталог",reason:"128 ГБ — явно ограниченный продуктовый сценарий, подтверждённый сохранённой карточкой; полнота каталога не заявляется."}]},
  'moysklad':{queries:[null,"Какие сервисы учёта рассмотреть в России для товаров, закупок и остатков интернет-магазина?","Какой сервис учёта рассмотреть в России для одновременной розничной и оптовой торговли?","Какие отдельные сервисы учёта рассмотреть в России для управления заказами и остатками при торговле на маркетплейсах?","Какую систему рассмотреть небольшому производству в России для учёта материалов и готовой продукции?"],needs:["Облачный складской учёт магазина","Учёт товаров и закупок интернет-магазина","Совместный учёт опта и розницы","Учёт заказов и остатков маркетплейсов","Учёт материалов и продукции малого производства"],audiences:["Небольшие магазины России","Интернет-магазины России","Компании России с оптовой и розничной торговлей","Продавцы на маркетплейсах России","Небольшие производства России"],quotes:["Розница Для одного магазина, сети или франшизы","Для интернет-магазинов и продавцов на маркетплейсах","Для оптовых компаний и дистрибьюторов","Для интернет-магазинов и продавцов на маркетплейсах","Для мастерской, цеха или небольшого завода"],source:b2bSource,exclusions:[{area:"Миграция, маркировка, конкретные интеграции и несколько складов",reason:"Не включены в компактный scope; рекламное описание не доказывает частоту этих намерений."},{area:"ERP/MES и сложное производство",reason:"Вопрос ограничен небольшим производством; упоминание системы не доказывает пригодность сложного workflow."},{area:"Все функции как единый факт",reason:"Перечень потребностей задаёт сценарий выбора продукта, а не утверждает наличие каждой функции у рекомендованного сервиса."}]},
 }
 const cases=manifest.cases.map(original=>{
  if(original.questions.length!==5)throw Error("Expected five approved questions per business")
  const spec=specs[original.id],targetMetric=expectedMetric[original.profile]
  const queries=spec.queries.map((query,index)=>query??original.questions[index])
  const geos=queries.map((query)=>({...original.geography,city:/минск/iu.test(query)?"Минск":null}))
  const groups=queries.map((_,index)=>({id:`${original.id}-need-${index+1}`,need:spec.needs[index],audience:spec.audiences[index],intent:"recommendation" as const,geography:geos[index],rationale:original.id==='mkd-master-minsk'&&index===2?"Сохраняется компактный совместный сценарий подвески и тормозов; не доказывает рекомендации по каждому направлению отдельно.":`Одна отдельная потребность компактного scope: ${spec.needs[index]}. Не имеет веса рыночного спроса.`,evidence:{...spec.source,quote:spec.quotes[index]}}))
  return{id:original.id,profile:original.profile,websiteUrl:original.websiteUrl,names:[...original.names],metric:targetMetric,geography:{...original.geography},groups,questions:queries.map((query,index)=>({id:`${original.id}-q${index+1}`,groupId:groups[index].id,query,geography:geos[index],sourceQuestionIndex:index+1,sourceQuestionHash:hash(original.questions[index]),expectedAnswer:expectedAnswer[targetMetric],measurementIntent:"recommendation" as const})),scopeExclusions:spec.exclusions,monitoringLimit:5}
 })
 const draft=sealPanelReviewDraft({version:"geo-question-panel-review-draft-v2",createdAt:"2026-12-07T00:00:00Z",status:"pending",humanReviewed:false,paidCallsAllowed:false,answerTransferAllowed:false,source:{version:manifest.version,hash:panelDraftHash(manifest)},cases})
 if(!validatePanelReviewDraft(draft,manifest).valid)throw Error("Generated draft is inconsistent")
 return draft
}
