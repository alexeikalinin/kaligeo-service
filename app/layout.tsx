import type { Metadata } from "next"
import localFont from "next/font/local"
import "./globals.css"

// Vendored originals and OFL licenses avoid Google Fonts URL parser/build failures.
const instrumentSerif = localFont({
  src: [
    { path: "../public/fonts/web/InstrumentSerif-Regular.ttf", weight: "400", style: "normal" },
    { path: "../public/fonts/web/InstrumentSerif-Italic.ttf", weight: "400", style: "italic" },
  ],
  adjustFontFallback: "Times New Roman",
  variable: "--font-serif",
  display: "swap",
})

const interTight = localFont({
  src: [
    { path: "../public/fonts/web/InterTight-Variable.ttf", weight: "400", style: "normal" },
    { path: "../public/fonts/web/InterTight-Variable.ttf", weight: "600", style: "normal" },
    { path: "../public/fonts/web/InterTight-Variable.ttf", weight: "800", style: "normal" },
    { path: "../public/fonts/web/InterTight-Variable.ttf", weight: "900", style: "normal" },
  ],
  variable: "--font-sans",
  display: "swap",
})

const jetbrainsMono = localFont({
  src: [
    { path: "../public/fonts/web/JetBrainsMono-Variable.ttf", weight: "400", style: "normal" },
    { path: "../public/fonts/web/JetBrainsMono-Variable.ttf", weight: "500", style: "normal" },
  ],
  variable: "--font-mono",
  display: "swap",
})

export const metadata: Metadata = {
  title: "KaliGEO — AI Search Visibility Audit",
  description:
    "GEO-аудит упоминаний бренда на утверждённой панели вопросов в доступных API-режимах. Исходные ответы, ограничения измерений и направления проверки.",
  openGraph: {
    title: "KaliGEO — AI Search Visibility Audit",
    description: "Упоминания бренда в выбранных API-режимах; ответы пользовательских приложений могут отличаться.",
    siteName: "KaliGEO",
  },
}

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="ru"
      className={`h-full ${instrumentSerif.variable} ${interTight.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        {/* Google Tag Manager */}
        <script dangerouslySetInnerHTML={{ __html: `
          (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
          new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
          j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
          'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
          })(window,document,'script','dataLayer','GTM-WRTHCHVF');
        `}} />
        {/* Yandex.Metrika counter */}
        <script dangerouslySetInnerHTML={{ __html: `
          (function(m,e,t,r,i,k,a){
            m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};
            m[i].l=1*new Date();
            for(var j=0;j<document.scripts.length;j++){if(document.scripts[j].src===r){return;}}
            k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)
          })(window,document,'script','https://mc.yandex.ru/metrika/tag.js?id=109349238','ym');
          ym(109349238,'init',{webvisor:true,clickmap:true,ecommerce:"dataLayer",accurateTrackBounce:true,trackLinks:true});
        `}} />
      </head>
      <body className="min-h-full flex flex-col">
        {/* GTM noscript fallback */}
        <noscript>
          <iframe
            src="https://www.googletagmanager.com/ns.html?id=GTM-WRTHCHVF"
            height="0" width="0"
            style={{display:"none",visibility:"hidden"}}
          />
        </noscript>
        <noscript>
          <div>
            <img src="https://mc.yandex.ru/watch/109349238" style={{position:"absolute",left:"-9999px"}} alt="" />
          </div>
        </noscript>
        {children}
      </body>
    </html>
  )
}
