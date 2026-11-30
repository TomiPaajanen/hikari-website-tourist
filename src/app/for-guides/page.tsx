import type { Metadata } from "next";
import { GuideRegistration } from "@/components/guide-registration";
import { LanguageProvider } from "@/components/language";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Tour Guide Registration",
  description: "Register to guide for TOIRO Journeys in Japan.",
};

export default function ForGuidesPage() {
  return (
    <LanguageProvider>
      <div className="mx-auto max-w-[1280px] text-center">
        <SiteHeader />
        <main>
          <GuideRegistration />
        </main>
        <SiteFooter />
      </div>
    </LanguageProvider>
  );
}
