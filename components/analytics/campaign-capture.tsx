"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { captureTags } from "../../lib/campaign-tags";

// Mounted once in the root layout, so a tagged landing on any page is remembered
// until the visitor sends an enquiry or books. Renders nothing.
export function CampaignCapture() {
  const pathname = usePathname();
  useEffect(() => {
    captureTags();
  }, [pathname]);
  return null;
}
