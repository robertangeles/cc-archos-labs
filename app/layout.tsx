import type { Metadata } from "next";
import { headers } from "next/headers";
import { Geist, Geist_Mono } from "next/font/google";
import { Header } from "../components/layout/header";
import { Footer } from "../components/layout/footer";
import {
  GoogleTagManager,
  GoogleTagManagerNoScript,
} from "../components/analytics/google-tag-manager";
import { MetaPixel } from "../components/analytics/meta-pixel";
import { GoogleAnalytics } from "../components/analytics/google-analytics";
import { ConsentBanner } from "../components/analytics/consent-banner";
import { CampaignCapture } from "../components/analytics/campaign-capture";
import { consentDefaultSnippet } from "../components/analytics/consent";
import { SearchProvider } from "../components/search/search-provider";
import { getSignedInLead } from "../lib/lead-display";
import {
  buildPageMetadata,
  getSiteSettings,
  getSiteUrl,
} from "../lib/site-config";
import { jsonLdScript } from "../lib/structured-data";
import {
  buildGraph,
  founderNode,
  metisNode,
  ref,
  SCHEMA_IDS,
} from "../lib/schema-graph";
import { sameAsFor } from "../lib/social-links";
import "./globals.css";

// Geist Sans + Geist Mono — DESIGN.md §347 lists Geist Sans as a viable
// substitute for Linear's proprietary display/text faces, and Geist Mono
// approximates Linear Mono. Both load via next/font/google so they're
// self-hosted at build time (no FOIT, no third-party request at runtime).
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  const meta = await buildPageMetadata({});
  return {
    ...meta,
    alternates: {
      ...meta.alternates,
      types: {
        "application/rss+xml": "/blog/feed.xml",
      },
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const settings = await getSiteSettings();
  const siteUrl = getSiteUrl();
  // proxy.ts mints this per request and forwards it on x-nonce. Every inline
  // script below needs it, because script-src no longer carries
  // 'unsafe-inline' — an inline script without the nonce does not execute.
  //
  // Undefined only if the proxy did not run, which its matcher makes true for
  // static assets only, never for a document. Left as undefined rather than
  // defaulted to a constant: a fixed fallback nonce would be worse than none,
  // since it would look like it was working while being trivially guessable.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // Read the lead session (if any) once at the root so the Header can
  // render the right auth state. cache() dedupes within the request, so
  // any descendant server component that calls getSignedInLead() reuses
  // this DB hit.
  const signedInLead = await getSignedInLead();

  // THE entity graph for the whole site. Every other page references these
  // nodes by @id instead of re-declaring its own copy — see lib/schema-graph.ts
  // for why that matters. Values still flow from site_setting, so an admin save
  // updates the graph without a deploy.
  const graph = buildGraph([
    {
      // ProfessionalService alongside Organization: it is the accurate type for
      // a consulting practice and unlocks service-oriented rich results that
      // bare Organization does not, without committing to LocalBusiness
      // semantics (no storefront, no opening hours).
      "@type": ["ProfessionalService", "Organization"],
      "@id": SCHEMA_IDS.org,
      name: settings.siteName,
      url: siteUrl,
      logo: `${siteUrl}/images/logo.png`,
      description: settings.description,
      foundingDate: "2026",
      // Melbourne, not Sydney. Every user-facing surface (home, /about,
      // /consulting) says Melbourne; this block said Sydney, so the one
      // machine-readable statement of where the business is was the only
      // one that was wrong. addressRegion disambiguates from Melbourne,
      // Florida. Unrelated to the Australia/Sydney IANA strings elsewhere —
      // those are the timezone, which Melbourne shares.
      address: {
        "@type": "PostalAddress",
        addressLocality: "Melbourne",
        addressRegion: "VIC",
        addressCountry: "AU",
      },
      areaServed: { "@type": "Country", name: "Australia" },
      // The brand's own accounts, not the founder's — see lib/social-links.ts.
      sameAs: Array.from(
        new Set([settings.linkedinUrl, ...sameAsFor("org")].filter(Boolean)),
      ),
      founder: ref(SCHEMA_IDS.person),
    },

    founderNode({
      founderName: settings.founderName,
      founderLinkedinUrl: settings.founderLinkedinUrl,
    }),

    // Declared globally so blog posts can reference #metis rather than minting
    // an anonymous Person on every article.
    metisNode(),

    {
      "@type": "WebSite",
      "@id": SCHEMA_IDS.website,
      name: settings.siteName,
      url: siteUrl,
      description: settings.description,
      inLanguage: "en-AU",
      publisher: ref(SCHEMA_IDS.org),
      // Sitelinks searchbox candidate. /search is noindex by design, which does
      // not matter here — this points at the endpoint, it does not ask Google
      // to index the results page.
      potentialAction: {
        "@type": "SearchAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: `${siteUrl}/search?q={search_term_string}`,
        },
        "query-input": "required name=search_term_string",
      },
    },
  ]);

  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-canvas text-ink font-sans">
        {/* Consent Mode v2 defaults — a synchronous inline script so it runs
            BEFORE the afterInteractive Google tags. Region-scoped: denied for
            EEA+UK+CH, granted elsewhere; re-applies any stored choice. */}
        {(process.env.NEXT_PUBLIC_GA_ID || process.env.NEXT_PUBLIC_GTM_ID) && (
          <script
            nonce={nonce}
            dangerouslySetInnerHTML={{ __html: consentDefaultSnippet() }}
          />
        )}
        {/* GTM <noscript> first thing after <body>. Env-driven; no-ops unset. */}
        <GoogleTagManagerNoScript gtmId={process.env.NEXT_PUBLIC_GTM_ID} />
        {/* Meta Pixel — installed in code, NOT in GTM (don't add it there too,
            or PageViews double-count). No-ops when the id is unset. Placed
            right after GTM's noscript so its own <noscript> beacon sits as
            early in <body> as possible (Meta's placement guidance). */}
        <MetaPixel
          pixelId={process.env.NEXT_PUBLIC_FB_PIXEL_ID}
          nonce={nonce}
        />
        {/* GA4 (gtag.js) — installed in code, NOT in GTM (don't add a GA4 tag
            there too, or page_views double-count). No-ops when the id is unset. */}
        <GoogleAnalytics gaId={process.env.NEXT_PUBLIC_GA_ID} nonce={nonce} />
        <GoogleTagManager gtmId={process.env.NEXT_PUBLIC_GTM_ID} nonce={nonce} />
        {/* Cookie-consent banner — shows once; Accept/Reject applies to GA4 +
            Meta live. Enabled whenever any tracker is configured. */}
        <ConsentBanner
          enabled={Boolean(
            process.env.NEXT_PUBLIC_GA_ID ||
              process.env.NEXT_PUBLIC_GTM_ID ||
              process.env.NEXT_PUBLIC_FB_PIXEL_ID,
          )}
        />
        <CampaignCapture />
        {/* One @graph, one script tag. Was two separate blocks with no
            cross-references between them. */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdScript(graph) }}
        />
        <SearchProvider>
          <Header
            lead={
              signedInLead ? { firstName: signedInLead.firstName } : null
            }
          />
          <div className="flex-1 flex flex-col">{children}</div>
          <Footer />
        </SearchProvider>
      </body>
    </html>
  );
}
