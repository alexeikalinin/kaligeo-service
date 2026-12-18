import { Document, Page, Text, View, StyleSheet, Font } from "@react-pdf/renderer"
import path from "node:path"
import { GEO_GUIDE_SECTIONS, GEO_GUIDE_TITLE, GEO_GUIDE_VERSION } from "@/lib/report/geo-guide"

Font.register({family:"GeoGuide",src:path.join(process.cwd(),"public/fonts/PTSans-Regular.ttf")})
Font.register({family:"GeoGuideBold",src:path.join(process.cwd(),"public/fonts/PTSans-Bold.ttf")})
const styles=StyleSheet.create({
  page:{fontFamily:"GeoGuide",fontSize:12,padding:48,color:"#0F1115",backgroundColor:"#FAFAF7"},
  title:{fontFamily:"GeoGuideBold",fontSize:26,marginBottom:16},
  subtitle:{fontSize:11,color:"#4B5563",lineHeight:1.5,marginBottom:24},
  section:{marginBottom:22},heading:{fontFamily:"GeoGuideBold",fontSize:16,marginBottom:8},
  body:{lineHeight:1.65},footer:{position:"absolute",bottom:24,left:48,fontSize:9,color:"#4B5563"},
})

/** Current educational guide. The former market research template is retained in Git history. */
export default function ResearchPDFDocument(){
  return <Document title={GEO_GUIDE_TITLE} author="KaliGEO" subject={GEO_GUIDE_VERSION}>
    {[0,1,2].map(index=><Page key={index} size="A4" style={styles.page}>
      <Text style={styles.title}>{index===0?GEO_GUIDE_TITLE:"GEO-аудит: проверяем выводы"}</Text>
      <Text style={styles.subtitle}>Методическое руководство · {GEO_GUIDE_VERSION}. Это не рыночное исследование: здесь нет подтверждённой статистики компаний или отраслевых бенчмарков.</Text>
      {GEO_GUIDE_SECTIONS.slice(index*2,index*2+2).map(section=><View key={section.title} style={styles.section} wrap={false}>
        <Text style={styles.heading}>{section.title}</Text><Text style={styles.body}>{section.body}</Text>
      </View>)}
      <Text style={styles.footer}>KaliGEO · {GEO_GUIDE_VERSION} · {index+1}/3</Text>
    </Page>)}
  </Document>
}
