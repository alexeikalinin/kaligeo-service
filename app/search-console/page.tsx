import Link from "next/link"
export const metadata = {
  title: "KaliGEO — поиск и внедрения",
  description: "Как подключить Google Search Console к KaliGEO и проверить изменения на страницах сайта.",
  alternates: { canonical: "https://app.kaligeo.by/search-console" },
}
export default function Page() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16 space-y-8 leading-relaxed">
      <a className="text-xl font-bold" href="https://kaligeo.by/">
        KaliGEO
      </a>
      <h1 className="text-4xl font-semibold">Какие страницы сайта стоит улучшить?</h1>
      <p>
        KaliGEO помогает отслеживать упоминания бизнеса в ответах нейросетей. В разделе «Поиск и внедрения»
        можно сопоставить результаты аудита с переходами из Google и проверить опубликованные правки.
      </p>
      <section className="space-y-4 rounded-2xl bg-stone-100 text-stone-900 p-6">
        <h2 className="text-xl font-semibold">Как работает подключение Google Search Console</h2>
        <ol className="list-decimal pl-5 space-y-3">
          <li>
            Войдите в кабинет KaliGEO, выберите сайт и нажмите «Подключить Google Search Console». Выберите
            аккаунт с доступом к ресурсу.
          </li>
          <li>
            Разрешите чтение данных Search Console. KaliGEO сверит адрес сайта со списком доступных ресурсов и
            покажет запросы, страницы, клики, показы и позиции. Сервис не меняет сайт и настройки Google.
          </li>
          <li>
            Изучите рекомендации и выдержки со страниц. Если у вас есть завершённый аудит, добавьте задачу в
            журнал. После внедрения сравните HTML, а затем показатели поиска за сопоставимые периоды.
          </li>
        </ol>
      </section>
      <p>
        Подключение добровольное. Чтобы удалить ключ и сводку, нажмите «Удалить данные» у источника. Уже
        созданные задачи сохранятся. Отозвать разрешение можно в{" "}
        <a className="underline" href="https://myaccount.google.com/connections">
          аккаунте Google
        </a>
        .
      </p>
      <Link className="inline-block bg-black text-white rounded-xl px-5 py-3" href="/my/search">
        Открыть кабинет KaliGEO →
      </Link>
      <footer className="flex flex-wrap gap-5 underline">
        <Link href="/legal/privacy">Политика конфиденциальности</Link>
        <Link href="/legal/offer">Условия использования</Link>
      </footer>
    </main>
  )
}
