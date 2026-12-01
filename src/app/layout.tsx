
import type { Metadata, Viewport } from 'next'
import { Inter, Plus_Jakarta_Sans } from 'next/font/google'
import './globals.css'


import { MobileNav } from '@/app/components/Navbars/mobile-nav'
import { SideNav } from '@/app/components/Navbars/side-nav'
import RealtimeNotificationToast from './components/Notifications/RealtimeNotificationToast'
import { BrizaRealtimeProvider } from './providers/BrizaRealtimeProvider'

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
})

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
})

export const metadata: Metadata = {
  metadataBase: new URL('https://briza.yuggupta.space'),

  title: {
    default: 'Briza — Connect. Share. Explore.',
    template: '%s | Briza',
  },

  description:
    'Briza is a social media platform to share photos and videos, connect with people, discover content, and communicate through real-time messaging and calls.',

  applicationName: 'Briza',
  generator: 'Next.js',

  openGraph: {
    title: 'Briza — Connect. Share. Explore.',
    description:
      'Your space to connect with the world. Share moments, discover content, and connect with people on Briza.',
    url: '/',
    siteName: 'Briza',
    images: [
      {
        url: '/images/briza_preview_image.png',
        width: 1200,
        height: 630,
        alt: 'Briza — Connect. Share. Explore.',
      },
    ],
    locale: 'en_US',
    type: 'website',
  },

  twitter: {
    card: 'summary_large_image',
    title: 'Briza — Connect. Share. Explore.',
    description:
      'Your space to connect with the world. Share moments and connect with people on Briza.',
    images: ['/images/briza_preview_image.png'],
  },

  icons: {
    icon: [
      {
        url: '/images/briza_logo.png',
        type: 'image/png',
      },
    ],
  },
}

export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#111318',
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,

}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className={`dark ${jakarta.variable} ${inter.variable}`}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin=""
        />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap"
        />
      </head>

      <body className="min-h-screen antialiased selection:bg-primary-container selection:text-on-primary-container overflow-x-hidden">
        <div className="flex min-h-screen w-full justify-center">
          <SideNav />

          <div className="flex min-h-0 min-w-0 flex-1 justify-center overflow-hidden md:pl-64">
            <BrizaRealtimeProvider>
              <RealtimeNotificationToast />
              {children}
            </BrizaRealtimeProvider>
          </div>

          <MobileNav />
        </div>
      </body>
    </html>
  )
}
