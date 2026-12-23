import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

export type Region = 'ru' | 'by' | 'default'

// Keep account, report links, callbacks and API traffic on their original host.
const publicAppPage = /^\/(?:pricing|order|search-console|research-2026|report\/demo|guides\/[^/]+|legal\/[^/]+)\/?$/
const landingPage = /^\/(?:index\.html|privacy\.html|blog\/index\.html|sitemap\.xml)?$/

function detectRegion(host: string): Region {
  if (host.includes('kaligeo.ru')) return 'ru'
  if (host.includes('kaligeo.by')) return 'by'
  return 'default'
}

export function proxy(request: NextRequest) {
  const host = request.headers.get('host') || ''
  const region = detectRegion(host)

  const response = NextResponse.next()
  const hostname = host.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '')
  const path = request.nextUrl.pathname
  if (hostname === 'app.kaligeo.by' && ['GET', 'HEAD'].includes(request.method) &&
      /^\/(?:privacy\.html|case-kaligeo-400\.html|blog(?:\/(?:[a-z0-9-]+\.html)?)?)$/.test(path)) {
    const target = new URL('https://kaligeo.by/')
    target.pathname = path === '/blog' || path === '/blog/index.html' ? '/blog/' : path
    for (const [k,v] of request.nextUrl.searchParams) {
      if (/^(utm_[a-z0-9_]+|gclid|yclid|fbclid|from)$/i.test(k)) target.searchParams.append(k,v)
    }
    return NextResponse.redirect(target, 301)
  }
  if ((hostname === 'kaligeo.ru' || hostname === 'www.kaligeo.ru') &&
      /^\/blog\/(?!index\.html$)[^/]+\.html$/.test(path) && ['GET', 'HEAD'].includes(request.method)) {
    const target = new URL('https://kaligeo.by')
    target.pathname = path
    target.search = request.nextUrl.search
    return NextResponse.redirect(target, 301)
  }
  if (hostname === 'app.kaligeo.ru' && /^\/tools\/domain-check\/?$/.test(path) && ['GET', 'HEAD'].includes(request.method)) {
    const target = new URL('https://app.kaligeo.by/tools/domain-check')
    target.search = request.nextUrl.search
    return NextResponse.redirect(target, 301)
  }
  if (process.env.RU_PUBLIC_ENABLED !== 'true' && ['GET', 'HEAD'].includes(request.method)) {
    const app = hostname === 'app.kaligeo.ru' && (path === '/' || publicAppPage.test(path))
    const landing = (hostname === 'kaligeo.ru' || hostname === 'www.kaligeo.ru') && landingPage.test(path)
    if (app || landing) {
      const target = new URL(app ? 'https://app.kaligeo.by' : 'https://kaligeo.by')
      target.pathname = path
      target.search = request.nextUrl.search
      return NextResponse.redirect(target, { status: 307, headers: { 'Cache-Control': 'no-store' } })
    }
  }
  if (/^\/(?:my|admin|audit|api|report)(?:\/|$)/.test(path) && !/^\/report\/demo\/?$/.test(path)) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  }
  response.headers.set('x-region', region)
  response.headers.set('x-host', host)
  return response
}

export const config = {
  // Применяем ко всем страницам кроме статики и системных роутов Next.js
  matcher: ['/((?!_next/static|_next/image|favicon|api/telegram|api/internal).*)'],
}
