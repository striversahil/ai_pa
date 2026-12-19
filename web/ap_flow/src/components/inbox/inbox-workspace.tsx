"use client";

import Link from "next/link";
import { Inbox, MessageSquarePlus, Sparkles } from "lucide-react";
import { cn } from "../ui";
import { ConversationList } from "./conversation-list";
import { ConversationThread } from "./conversation-thread";
import { ContactPanel } from "./contact-panel";
import { ALL_FILTERS } from "./inbox-query";
import { NewChatDialog } from "./new-chat-dialog";
import { TemplatePicker } from "./template-picker";
import { useInboxState, type InboxWorkspaceProps } from "./use-inbox-state";

export function InboxWorkspace(props: InboxWorkspaceProps) {
  const s = useInboxState(props);
  const selected = s.selectedConversation;
  const openTemplates = () => {
    s.setPickerError(null);
    s.setPickerOpen(true);
  };
  const openNewChat = () => {
    s.setNewChatError(null);
    s.setNewChatOpen(true);
  };

  return (
    <div className="relative grid h-[calc(100dvh-118px)] min-h-[560px] overflow-hidden rounded-[22px] border border-[var(--line)] bg-white shadow-[0_24px_70px_-58px_rgba(20,20,18,0.55)] lg:h-[calc(100dvh-134px)] lg:grid-cols-[350px_minmax(0,1fr)]">
      <ConversationList
        conversations={s.conversations}
        counts={s.counts}
        selectedId={s.selectedId}
        onSelect={s.selectConversation}
        filters={s.filters}
        onFiltersChange={(next) => s.setFilters((current) => ({ ...current, ...next }))}
        searchInput={s.searchInput}
        onSearchInputChange={(value) => {
          s.setSearchInput(value);
          if (!value) s.setQuery("");
        }}
        onRefresh={() => void s.refreshAll()}
        refreshing={s.refreshing}
        sources={s.sources}
        users={s.users}
        webhookAt={s.webhookAt}
        onNewChat={openNewChat}
        onClearFilters={() => {
          s.setFilters(ALL_FILTERS);
          s.setSearchInput("");
          s.setQuery("");
        }}
      />

      <section
        className={cn(
          "relative flex min-h-0 min-w-0 flex-col bg-white",
          s.selectedId ? "flex" : "hidden lg:flex"
        )}
      >
        {selected ? (
          <ConversationThread
            conversation={selected}
            messages={s.messages}
            loadingThread={s.loadingThread}
            now={s.now}
            contactOpen={s.contactOpen}
            onBack={() => s.setSelectedId(null)}
            onToggleContact={() => s.setContactOpen((value) => !value)}
            onOpenTemplates={openTemplates}
            onMode={(mode) => void s.changeMode(mode)}
            busy={s.busy}
            text={s.text}
            onTextChange={s.setText}
            onSend={() => void s.handleSend()}
            error={s.error}
            notice={s.notice}
            focusToken={s.focusToken}
          />
        ) : (
          <div className="flex h-full min-h-[560px] flex-col items-center justify-center px-8 text-center">
            <div className="grid h-14 w-14 place-items-center rounded-[18px] bg-[var(--brand-soft)] text-[#5e7015]">
              <Inbox size={25} />
            </div>
            <h2 className="mt-4 text-[18px] font-semibold tracking-[-0.03em] text-[var(--ink)]">
              Pick a conversation
            </h2>
            <p className="mt-1.5 max-w-[320px] text-[12px] leading-relaxed text-[var(--muted)]">
              One global pool for WhatsApp chats, marketplace leads and campaign responses. Open any thread to see
              the lead, its interactions and reply inside the WhatsApp window.
            </p>
            <button type="button" onClick={openNewChat} className="btn btn-primary mt-5">
              <MessageSquarePlus size={14} /> New chat
            </button>
            <Link
              href="/templates"
              className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6b7f1a] hover:underline"
            >
              <Sparkles size={12} /> Browse approved templates
            </Link>
          </div>
        )}
      </section>

      {s.contactOpen && selected ? (
        <>
          <button
            type="button"
            aria-label="Close contact details"
            onClick={() => s.setContactOpen(false)}
            className="absolute inset-0 z-20 bg-slate-950/20 backdrop-blur-[1px] lg:hidden"
          />
          <ContactPanel
            open={s.contactOpen}
            conversation={selected}
            lead={s.activeLead}
            users={s.users}
            onClose={() => s.setContactOpen(false)}
            onMode={(mode) => void s.changeMode(mode)}
            onOpenTemplates={() => {
              s.setContactOpen(false);
              openTemplates();
            }}
            onRename={s.renameContact}
            onPatchLead={s.patchLead}
            busy={s.busy}
          />
        </>
      ) : null}

      {s.pickerOpen && selected ? (
        <TemplatePicker
          templates={s.templates}
          phone={selected.phone}
          onClose={() => s.setPickerOpen(false)}
          onSend={(templateId, params) => void s.sendTemplate(templateId, params)}
          onScheduled={(name) => s.setNotice("Scheduled: " + name + ". Manage it in Schedules.")}
          busy={s.busy}
          error={s.pickerError}
        />
      ) : null}

      <NewChatDialog
        open={s.newChatOpen}
        onClose={() => s.setNewChatOpen(false)}
        onSubmit={(phone, name) => void s.createConversation(phone, name)}
        busy={s.creating}
        error={s.newChatError}
        defaultCountry={s.defaultCountry}
      />
    </div>
  );
}
