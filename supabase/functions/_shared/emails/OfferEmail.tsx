import {
  Body,
  Button,
  Container,
  Head,
  Hr,
  Html,
  Img,
  Preview,
  Text,
} from "npm:@react-email/components@^1";
import * as React from "npm:react@^19";
import { LOGO_HEIGHT, LOGO_SRC, LOGO_WIDTH } from "./logo.ts";

// Answer to a MAKE_OFFER: accepted (checkout link, held until expiresAt) or declined.
export interface OfferEmailProps {
  accepted: boolean;
  name: string;
  productName: string;
  size: string | null;
  amount: number;
  listPrice: number;
  checkoutUrl?: string;
  expiresAt?: string; // ISO
  productUrl?: string;
}

const uah = (n: number) => `${n.toLocaleString("uk-UA").replace(/\u00a0/g, " ")} UAH`;

function kyivStamp(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Kyiv",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(new Date(iso))
    .replace(",", " /");
}

export const OfferEmail = (p: OfferEmailProps) => (
  <Html>
    <Head />
    <Preview>
      {p.accepted ? "Your offer was accepted" : "Your offer was declined"} — METALLURG™
    </Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={eyebrow}>{p.accepted ? "// OFFER_ACCEPTED" : "// OFFER_DECLINED"}</Text>
        <Img src={LOGO_SRC} width={LOGO_WIDTH} height={LOGO_HEIGHT} alt="METALLURG" style={logo} />

        <Text style={text}>
          {p.accepted ? (
            <>
              {p.name}, your offer was accepted. The object is held for you until{" "}
              <strong>{p.expiresAt ? kyivStamp(p.expiresAt) : "—"} Kyiv</strong>.
            </>
          ) : (
            <>
              {p.name}, your offer was declined this time. The object stays in the archive at its
              listed price.
            </>
          )}
        </Text>

        <Hr style={hr} />
        <Text style={eyebrow}>// OBJECT</Text>
        <Text style={line}>
          {p.productName}
          {p.size ? ` / ${p.size}` : ""}
        </Text>
        <Text style={line}>
          LISTED: <span style={strike}>{uah(p.listPrice)}</span>
        </Text>
        <Text style={line}>
          YOUR_OFFER: <strong>{uah(p.amount)}</strong>
        </Text>
        <Hr style={hr} />

        {p.accepted && p.checkoutUrl ? (
          <>
            <Button href={p.checkoutUrl} style={button}>
              CHECKOUT_AT_YOUR_PRICE →
            </Button>
            <Text style={footer}>
              Delivery is added at checkout. After the time above the hold ends and the object goes
              back to the archive.
            </Text>
          </>
        ) : p.productUrl ? (
          <Button href={p.productUrl} style={buttonOutline}>
            OPEN_OBJECT →
          </Button>
        ) : null}

        <Text style={footer}>Questions: Telegram @mtl_support.</Text>
      </Container>
    </Body>
  </Html>
);

export default OfferEmail;

const main = {
  backgroundColor: "#ffffff",
  fontFamily: "'IBM Plex Mono', 'Courier New', monospace",
};
const container = { maxWidth: "480px", margin: "0 auto", padding: "40px 24px" };
const eyebrow = {
  fontSize: "10px",
  letterSpacing: "0.3em",
  textTransform: "uppercase" as const,
  color: "#9ca3af",
  margin: "0 0 8px",
};
const logo = { margin: "0 0 24px" };
const text = { fontSize: "13px", lineHeight: "22px", color: "#111827", margin: "0 0 20px" };
const line = { fontSize: "12px", lineHeight: "20px", color: "#111827", margin: "0" };
const strike = { textDecoration: "line-through", color: "#9ca3af" };
const hr = { borderColor: "#e5e7eb", margin: "16px 0" };
const button = {
  display: "block",
  backgroundColor: "#000000",
  color: "#ffffff",
  fontSize: "12px",
  fontWeight: 700,
  letterSpacing: "0.15em",
  textAlign: "center" as const,
  padding: "16px 0",
  margin: "8px 0 16px",
};
const buttonOutline = {
  ...button,
  backgroundColor: "#ffffff",
  color: "#000000",
  border: "1px solid #000000",
};
const footer = { fontSize: "10px", lineHeight: "18px", color: "#9ca3af", margin: "0 0 8px" };
