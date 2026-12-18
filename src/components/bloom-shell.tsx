import { Link } from "./bloom-navigation";
import { useLocation } from "react-router";
import {
  ArrowUpRight,
  Download,
  Instagram,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
} from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";
import { Toaster } from "sonner";
import {
  businessAddress,
  businessEmail,
  businessWhatsAppNumber,
  instagram,
  whatsapp,
} from "@/lib/bloom";
import type { StoreData } from "@/lib/bloom-api";
import { trackBloomEvent } from "@/lib/bloom-analytics";
import { BloomLogo } from "./bloom-logo";

const StoreContext = createContext<(StoreData & { refreshStore: () => Promise<void> }) | null>(
  null,
);
export function useBloom() {
  const store = useContext(StoreContext);
  if (!store) throw new Error("Store context is missing");
  return store;
}

export function WhatsAppIcon() {
  return (
    <span className="whatsapp-mark" aria-hidden="true">
      <MessageCircle size={30} strokeWidth={1.8} />
      <Phone size={13} strokeWidth={2.4} />
    </span>
  );
}

export function BloomShell({
  store,
  refreshStore,
  children,
}: {
  store: StoreData;
  refreshStore: () => Promise<void>;
  children: ReactNode;
}) {
  const path = useLocation().pathname.replace(/\/+$/, "") || "/";
  const brand = store.settings["brand_name"] || "The Gifting Bloom";
  const social = store.settings["instagram"] || instagram;
  const address = store.settings["contact_address"]?.trim() || businessAddress;
  const email = store.settings["contact_email"]?.trim() || businessEmail;
  const chat = whatsapp(businessWhatsAppNumber, "Hi " + brand + "! I'd like to ask about a gift.");

  return (
    <StoreContext.Provider value={{ ...store, refreshStore }}>
      <Toaster position="bottom-center" />
      {children}
      {!path.startsWith("/admin") && (
        <>
          <footer className="bloom-footer">
            <div className="wrap footer-grid">
              <div className="footer-brand">
                <Link to="/" className="wordmark">
                  <BloomLogo src={store.settings["logo"]} />
                  <span>{brand}</span>
                </Link>
                <p>{store.settings["tagline"] || "Handmade with love. Gifted with feelings."}</p>
                <a className="text-link" href={social} target="_blank" rel="noreferrer">
                  <Instagram size={17} /> Instagram <ArrowUpRight size={14} />
                </a>
              </div>
              <div className="footer-contact">
                <h2>
                  <MapPin size={17} aria-hidden="true" /> Address
                </h2>
                <address className="preserve-lines">{address}</address>
              </div>
              <div className="footer-contact">
                <h2>
                  <Phone size={17} aria-hidden="true" /> Contact number
                </h2>
                <a
                  href={`tel:+${businessWhatsAppNumber}`}
                  onClick={() => trackBloomEvent("contact_click", { contact_method: "phone" })}
                >
                  +91 87679 80311
                </a>
              </div>
              <div className="footer-contact">
                <h2>
                  <Mail size={17} aria-hidden="true" /> Email
                </h2>
                <a
                  href={`mailto:${email}`}
                  onClick={() => trackBloomEvent("contact_click", { contact_method: "email" })}
                >
                  {email}
                </a>
              </div>
            </div>
            <div className="wrap footer-bottom">
              <p>
                Copyright 2026 <Link to="/">The Gifting Bloom</Link>. All rights reserved.
              </p>
            </div>
          </footer>
          {chat && (
            <a
              className="floating-chat"
              href={chat}
              aria-label="Chat on WhatsApp"
              title="Chat on WhatsApp"
              target="_blank"
              rel="noreferrer"
              onClick={() => trackBloomEvent("contact_click", { contact_method: "whatsapp" })}
            >
              <WhatsAppIcon />
            </a>
          )}
          <a
            className="floating-catalogue"
            href="/the-gifting-bloom-catalogue.pdf"
            download="The-Gifting-Bloom-Catalogue.pdf"
            aria-label="Download catalogue"
            title="Download catalogue"
            onClick={() => trackBloomEvent("contact_click", { contact_method: "catalogue" })}
          >
            <Download size={18} aria-hidden="true" />
            <span>Download catalogue</span>
          </a>
        </>
      )}
    </StoreContext.Provider>
  );
}
