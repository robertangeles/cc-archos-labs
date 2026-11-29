import type { Metadata } from "next";
import { ContactForm } from "../../components/contact/contact-form";
import { buildPageMetadata, getSiteSettings } from "../../lib/site-config";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "Contact",
    description:
      "Tell us what you're working on. We respond within one business day. No pitch, no qualification gauntlet.",
    path: "/contact",
  });
}

export default async function ContactPage() {
  const { contactEmail } = await getSiteSettings();
  return (
    <main className="flex flex-1 flex-col bg-canvas">
      <section className="mx-auto w-full max-w-[760px] px-6 pt-24 pb-32 md:px-12">
        <p className="uppercase text-eyebrow text-ink-subtle">
          Contact
        </p>
        <h1 className="mt-4 text-display-md text-ink md:text-display-lg">
          Tell us what&rsquo;s broken.
        </h1>
        <p className="mt-6 max-w-[560px] text-[18px] leading-[1.6] text-ink-subtle">
          A few sentences is enough. The more specific, the more useful our
          first reply will be. If we can&rsquo;t help, we&rsquo;ll tell you
          that too.
        </p>
        <p className="mt-4 max-w-[560px] text-[15px] leading-[1.6] text-ink-tertiary">
          Conversations are confidential. Happy to sign an NDA if you need one
          in place first.
        </p>

        <div className="mt-12">
          <ContactForm fallbackEmail={contactEmail} />
        </div>
      </section>
    </main>
  );
}
