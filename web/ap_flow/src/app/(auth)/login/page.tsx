import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { LoginForm } from "@/components/login-form";
import { Brand } from "@/components/brand";
import { APP_TAGLINE } from "@/lib/brand";
import { Check, MessageCircle, ShieldCheck, Sparkles } from "lucide-react";

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect("/");

  return (
    <main className="flex min-h-screen flex-col lg:flex-row">
      <section className="sidebar-grid relative hidden w-[53%] overflow-hidden bg-[#121210] p-10 text-white lg:flex lg:flex-col xl:p-14">
        <div className="relative z-10">
          <Brand light />
        </div>
        <div className="relative z-10 my-auto max-w-[520px] py-12">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#d9ff57]/25 bg-[#d9ff57]/[0.08] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#d9ff57]">
            <Sparkles size={12} /> Official Cloud API
          </div>
          <h1 className="text-[46px] font-semibold leading-[1.02] tracking-[-0.06em] xl:text-[58px]">
            {APP_TAGLINE}
            <br />
            <span className="gradient-text">Without the busywork.</span>
          </h1>
          <p className="mt-6 max-w-[410px] text-[14px] leading-relaxed text-slate-400">
            Build approved templates, import clean audiences, send campaigns, and answer replies from one calm
            workspace.
          </p>

          <div className="mt-9 space-y-3.5">
            {[
              "Template builder with approval tracking",
              "Excel import, cleaning and opt-out checks",
              "Live inbox with 24-hour window guardrails",
            ].map((item) => (
              <div key={item} className="flex items-center gap-2.5 text-[12.5px] text-slate-300">
                <span className="grid h-5 w-5 place-items-center rounded-full bg-[#d9ff57]/10 text-[#d9ff57]">
                  <Check size={11} strokeWidth={3} />
                </span>
                {item}
              </div>
            ))}
          </div>

          <div className="mt-10 max-w-[390px] rounded-2xl border border-white/[0.08] bg-white/[0.04] p-4 backdrop-blur">
            <div className="flex items-start gap-3">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#d9ff57]/12 text-[#d9ff57]">
                <MessageCircle size={15} />
              </div>
              <div>
                <p className="text-[11.5px] leading-relaxed text-slate-300">
                  “We moved 14,000 order updates off a shared inbox and into ap_flow. Delivery rate went from
                  guesswork to 97%.”
                </p>
                <p className="mt-2 text-[10px] font-medium text-slate-500">Priya N. · Operations lead, D2C brand</p>
              </div>
            </div>
          </div>
        </div>
        <div className="relative z-10 flex items-center gap-2 text-[10px] text-slate-500">
          <ShieldCheck size={12} /> Official WhatsApp Cloud API · Data encrypted at rest
        </div>
        <div className="pointer-events-none absolute -right-28 top-1/4 h-80 w-80 rounded-full bg-[#d9ff57]/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-72 w-72 rounded-full bg-[#d9ff57]/[0.06] blur-3xl" />
      </section>

      <section className="flex flex-1 items-center justify-center bg-[var(--canvas)] px-5 py-10 sm:px-8">
        <div className="w-full max-w-[410px]">
          <div className="mb-8 lg:hidden">
            <Brand />
          </div>
          <LoginForm />
          <p className="mt-8 text-center text-[10px] leading-relaxed text-[var(--muted)]">
            By signing in you agree to use WhatsApp messaging responsibly and honour customer opt-outs.
          </p>
        </div>
      </section>
    </main>
  );
}
