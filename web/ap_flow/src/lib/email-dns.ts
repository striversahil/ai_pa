import { extractTxtRecords } from "./email-utils";
import type { EmailDeliverabilityCheck } from "./email-types";

const DOH_ENDPOINT = "https://cloudflare-dns.com/dns-query";

interface TxtLookup {
  records: string[];
  error: string | null;
}

async function lookupTxt(name: string): Promise<TxtLookup> {
  try {
    const url = DOH_ENDPOINT + "?name=" + encodeURIComponent(name) + "&type=TXT";
    const response = await fetch(url, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) return { records: [], error: "DNS lookup returned HTTP " + response.status + "." };
    const json = (await response.json()) as {
      Answer?: Array<{ data?: string; type?: number }>;
      Status?: number;
    };
    if (typeof json.Status === "number" && json.Status !== 0 && json.Status !== 3) {
      return { records: [], error: "DNS lookup failed with status " + json.Status + "." };
    }
    return { records: extractTxtRecords(json.Answer), error: null };
  } catch (error) {
    return { records: [], error: error instanceof Error ? error.message : "DNS lookup failed." };
  }
}

function spfCheck(root: TxtLookup, bounce: TxtLookup, domain: string): EmailDeliverabilityCheck {
  const rootSpf = root.records.filter((record) => /^v=spf1(\s|$)/i.test(record));
  const bounceSpf = bounce.records.filter((record) => /^v=spf1(\s|$)/i.test(record));
  const records = [
    ...bounceSpf.map((record) => "cf-bounce." + domain + ": " + record),
    ...rootSpf.map((record) => domain + ": " + record),
  ];
  if (bounce.error && root.error) {
    return {
      key: "spf",
      label: "SPF",
      status: "warn",
      message: "Could not query DNS: " + (bounce.error || root.error),
      records,
      advice: "Retry the check once DNS-over-HTTPS is reachable.",
    };
  }
  const bounceValid = bounceSpf.some((record) => record.toLowerCase().includes("include:_spf.mx.cloudflare.net"));
  if (bounceValid) {
    return {
      key: "spf",
      label: "SPF",
      status: "pass",
      message:
        "Cloudflare sending SPF is published on cf-bounce." +
        domain +
        (rootSpf.length ? "" : ". Root-domain SPF (Email Routing) is not set."),
      records,
    };
  }
  if (bounceSpf.length > 0) {
    return {
      key: "spf",
      label: "SPF",
      status: "warn",
      message: "SPF exists on cf-bounce." + domain + " but does not include Cloudflare's sending include.",
      records,
      advice: 'Use: v=spf1 include:_spf.mx.cloudflare.net ~all on cf-bounce.' + domain,
    };
  }
  if (rootSpf.length > 0) {
    return {
      key: "spf",
      label: "SPF",
      status: "warn",
      message: "SPF found on the root domain but not on cf-bounce." + domain + ", which Cloudflare Email Sending expects.",
      records,
      advice: "Add TXT on cf-bounce." + domain + ': "v=spf1 include:_spf.mx.cloudflare.net ~all"',
    };
  }
  return {
    key: "spf",
    label: "SPF",
    status: "missing",
    message: "No SPF record found for " + domain + ".",
    records,
    advice: "Add TXT on cf-bounce." + domain + ': "v=spf1 include:_spf.mx.cloudflare.net ~all"',
  };
}

function dkimCheck(records: TxtLookup, domain: string, selector: string): EmailDeliverabilityCheck {
  const name = selector + "._domainkey." + domain;
  const dkim = records.records.filter(
    (record) => /v=dkim1/i.test(record) || (/\bp\s*=\s*[a-z0-9+/]{20,}/i.test(record))
  );
  if (records.error) {
    return {
      key: "dkim",
      label: "DKIM",
      status: "warn",
      message: "Could not query DNS for " + name + ": " + records.error,
      records: [],
    };
  }
  if (dkim.length > 0) {
    return {
      key: "dkim",
      label: "DKIM",
      status: "pass",
      message: "DKIM public key is published at " + name + ".",
      records: dkim.map((record) => name + ": " + record.slice(0, 160)),
    };
  }
  return {
    key: "dkim",
    label: "DKIM",
    status: "missing",
    message: "No DKIM record found at " + name + ".",
    records: records.records,
    advice:
      "Onboard " +
      domain +
      " in Cloudflare Email Sending so the DKIM TXT record at " +
      name +
      " is added, or enter the selector shown in your dashboard.",
  };
}

function dmarcCheck(records: TxtLookup, domain: string): EmailDeliverabilityCheck {
  const name = "_dmarc." + domain;
  const dmarc = records.records.filter((record) => /^v=dmarc1(\s|;|$)/i.test(record));
  if (records.error) {
    return {
      key: "dmarc",
      label: "DMARC",
      status: "warn",
      message: "Could not query DNS for " + name + ": " + records.error,
      records: [],
    };
  }
  if (dmarc.length === 0) {
    return {
      key: "dmarc",
      label: "DMARC",
      status: "missing",
      message: "No DMARC record found at " + name + ".",
      records: [],
      advice: 'Add TXT on _dmarc.' + domain + ': "v=DMARC1; p=none; rua=mailto:dmarc@' + domain + '"',
    };
  }
  const policy = /\bp\s*=\s*(none|quarantine|reject)\b/i.exec(dmarc[0])?.[1]?.toLowerCase() || "";
  return {
    key: "dmarc",
    label: "DMARC",
    status: policy ? "pass" : "warn",
    message: policy
      ? "DMARC is published on " + name + " with policy p=" + policy + "."
      : "DMARC record exists on " + name + " but no valid p= policy was found.",
    records: dmarc.map((record) => name + ": " + record),
    advice: policy ? undefined : "Include p=none, p=quarantine or p=reject.",
  };
}

export async function checkEmailDns(domain: string, dkimSelector: string): Promise<EmailDeliverabilityCheck[]> {
  const selector = dkimSelector || "cf-bounce";
  const [root, bounce, dkim, dmarc] = await Promise.all([
    lookupTxt(domain),
    lookupTxt("cf-bounce." + domain),
    lookupTxt(selector + "._domainkey." + domain),
    lookupTxt("_dmarc." + domain),
  ]);
  return [spfCheck(root, bounce, domain), dkimCheck(dkim, domain, selector), dmarcCheck(dmarc, domain)];
}
