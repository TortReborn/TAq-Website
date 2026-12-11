import "./globals.css";
import { Roboto } from "next/font/google";
import type { ReactNode } from "react";
import SiteShell from "@/components/SiteShell";
const roboto = Roboto({
  weight: ['400', '500', '700', '900'],
  style: ['normal', 'italic'],
  subsets: ['latin'],
  display: 'swap',
  preload: false,
  variable: '--font-roboto',
});

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // suppressHydrationWarning: the blocking <head> script below stamps
    // data-theme on <html> before hydration, which React would otherwise
    // report as a server/client attribute mismatch on every load.
    <html lang="en" className={roboto.variable} suppressHydrationWarning>
      <head>
        {/* Blocking script to prevent dark mode flash */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  // Dark is the site default — light only when explicitly chosen
                  var savedTheme = localStorage.getItem('theme');
                  if (savedTheme !== 'light') {
                    document.documentElement.setAttribute('data-theme', 'dark');
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
        <link
          rel="preload"
          href="/images/profile/game.subset.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <title>The Aquarium</title>
        <meta name="description" content="The Aquarium's Wynncraft guild map, leaderboards, member profiles, and raid tools." />

        {/* Open Graph */}
        <meta property="og:title" content="The Aquarium" />
        <meta property="og:description" content="The Aquarium's Wynncraft guild map, leaderboards, member profiles, and raid tools." />
        <meta property="og:image" content="https://the-aquarium.com/images/guildimages/icontransparent.png" />
        <meta property="og:url" content="https://the-aquarium.com" />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="The Aquarium" />

        {/* Twitter Card */}
        <meta name="twitter:card" content="summary" />
        <meta name="twitter:title" content="The Aquarium" />
        <meta name="twitter:description" content="The Aquarium's Wynncraft guild map, leaderboards, member profiles, and raid tools." />
        <meta name="twitter:image" content="https://the-aquarium.com/images/guildimages/icontransparent.png" />

        {/* SEO */}
        <meta name="keywords" content="Wynncraft, The Aquarium, guild, territory map, leaderboard, Minecraft, MMORPG, guild wars, Tort Reborn, Wynn, guild stats" />
        <link rel="canonical" href="https://the-aquarium.com/" />

        {/* Favicon */}
        <link rel="icon" type="image/png" href="/images/guildimages/icontransparent.64.png" />
        <link rel="apple-touch-icon" href="/images/guildimages/icontransparent.180.png" />

        {/* Structured Data */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "Organization",
              "name": "The Aquarium",
              "description": "Wynncraft guild tools for maps, rankings, raids, and member stats",
              "url": "https://the-aquarium.com"
            })
          }}
        />

      </head>
      <body style={{
        display: 'flex',
        flexDirection: 'column',
        minHeight: '100vh',
        margin: 0,
        color: 'var(--text-primary)',
        background: 'var(--bg-gradient)',
        fontFamily: "var(--font-roboto), ui-sans-serif, system-ui, sans-serif"
      }}>
        <SiteShell>{children}</SiteShell>
      </body>
    </html>
  );
}
