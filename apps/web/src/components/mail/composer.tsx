"use client";

import { createShortcutMatcher, detectPlatform } from "@repo/core/shortcuts";
import { AlertDialog } from "@repo/ui/alert-dialog";
import { Button } from "@repo/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@repo/ui/dialog";
import { IconButton } from "@repo/ui/icon-button";
import { InlineMessage } from "@repo/ui/inline-message";
import { Select } from "@repo/ui/select";
import { useQueryClient } from "@tanstack/react-query";
import { Paperclip, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useMemo, useRef, useState } from "react";
import { MailApiError, mailApi } from "@/lib/mail/client";
import type { MailAccountView } from "@/lib/mail/types";
import { useMail } from "./mail-provider";
import { formatBytes } from "./format";

export interface ComposeInit {
  mode?: "new" | "reply" | "forward";
  accountId?: string;
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  text?: string;
  /** The message being answered: threading headers come from it on the server. */
  replyToId?: string;
  /** An existing draft that this composer replaces when saved or sent. */
  draftId?: string;
}

const ATTACHMENT_LIMIT = 4 * 1024 * 1024;

/**
 * The composer: a focused modal task with an obvious way out (HIG ›
 * Modality). Nothing is sent without pressing Send. Closing with unsaved
 * changes asks whether to keep a draft, the way Mail does.
 */
export function Composer({
  init,
  accounts,
  onClose,
}: {
  init: ComposeInit;
  accounts: MailAccountView[];
  onClose: () => void;
}) {
  const t = useTranslations("Mail.composer");
  const te = useTranslations("Mail.errors");
  const { notify, syncNow } = useMail();
  const queryClient = useQueryClient();
  const formId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const toField = useRef<HTMLInputElement>(null);
  const bodyField = useRef<HTMLTextAreaElement>(null);

  const [accountId, setAccountId] = useState(init.accountId ?? accounts[0]?.id ?? "");
  const [to, setTo] = useState(init.to ?? "");
  const [cc, setCc] = useState(init.cc ?? "");
  const [bcc, setBcc] = useState(init.bcc ?? "");
  const [showCc, setShowCc] = useState(Boolean(init.cc || init.bcc));
  const [subject, setSubject] = useState(init.subject ?? "");
  const [text, setText] = useState(init.text ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [draftId, setDraftId] = useState(init.draftId ?? null);
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [busy, setBusy] = useState<"send" | "save" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const snapshot = JSON.stringify([accountId, to, cc, bcc, subject, text, files.map((f) => f.name + f.size)]);
  const initial = useMemo(
    () =>
      JSON.stringify([
        init.accountId ?? accounts[0]?.id ?? "",
        init.to ?? "",
        init.cc ?? "",
        init.bcc ?? "",
        init.subject ?? "",
        init.text ?? "",
        [],
      ]),
    [init, accounts],
  );
  const dirty = snapshot !== (savedSnapshot ?? initial);
  const totalSize = files.reduce((sum, file) => sum + file.size, 0);
  const title = init.mode === "reply" ? t("replyTitle") : init.mode === "forward" ? t("forwardTitle") : t("newTitle");

  const formData = () => {
    const data = new FormData();
    data.set("accountId", accountId);
    data.set("to", to);
    data.set("cc", cc);
    data.set("bcc", bcc);
    data.set("subject", subject);
    data.set("text", text);
    data.set("replyToId", init.replyToId ?? "");
    data.set("draftId", draftId ?? "");
    for (const file of files) data.append("attachments", file);
    return data;
  };

  const fail = (caught: unknown) => setError(caught instanceof MailApiError ? caught.code : "failed");

  const send = async () => {
    if (busy) return;
    if (totalSize > ATTACHMENT_LIMIT) return setError("too_large");
    setBusy("send");
    setError(null);
    try {
      const result = await mailApi.send(formData());
      notify({ message: result.warnings.includes("sent_copy_failed") ? t("sentCopyWarning") : t("sent") });
      onClose();
      void queryClient.invalidateQueries({ queryKey: ["mail"] });
      void syncNow();
    } catch (caught) {
      fail(caught);
      setBusy(null);
    }
  };

  const saveDraft = async (closeAfter = false) => {
    if (busy) return;
    if (totalSize > ATTACHMENT_LIMIT) return setError("too_large");
    setBusy("save");
    setError(null);
    try {
      const result = await mailApi.saveDraft(formData());
      setDraftId(result.draftId);
      setSavedSnapshot(snapshot);
      void queryClient.invalidateQueries({ queryKey: ["mail"] });
      if (closeAfter) {
        notify({ message: t("draftSaved") });
        onClose();
      }
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
    }
  };

  const deleteDraft = async () => {
    if (!draftId) return onClose();
    setBusy("delete");
    try {
      await mailApi.deleteDraft(draftId);
      void queryClient.invalidateQueries({ queryKey: ["mail"] });
      onClose();
    } catch (caught) {
      fail(caught);
      setBusy(null);
    }
  };

  const requestClose = () => {
    if (busy === "send") return;
    if (dirty) setConfirmClose(true);
    else onClose();
  };

  const [matcher] = useState(() =>
    typeof navigator === "undefined" ? null : createShortcutMatcher(detectPlatform(navigator)),
  );

  const field = "h-8 min-w-0 flex-1 bg-transparent text-body text-label outline-none placeholder:text-label-secondary";
  const row = "flex items-center gap-2 border-b border-separator px-4";
  const rowLabel = "w-16 shrink-0 text-body text-label-secondary";

  return (
    <Dialog open onOpenChange={(open) => !open && requestClose()}>
      <DialogContent
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          // New messages start in To; replies and forwards in the message body.
          event.preventDefault();
          (init.to || init.mode === "forward" ? bodyField : toField).current?.focus();
        }}
        className="h-[min(44rem,calc(100dvh-2rem))] w-[min(46rem,calc(100vw-2rem))] max-sm:h-dvh max-sm:max-h-dvh max-sm:w-screen max-sm:rounded-none"
        onKeyDown={(event) => {
          if (matcher?.handle(event.nativeEvent, { typing: true }) === "sendMessage") {
            event.preventDefault();
            void send();
          }
        }}
      >
        <form
          id={formId}
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <div className="flex h-13 shrink-0 items-center gap-2 border-b border-separator px-3">
            <IconButton label={t("close")} icon={<X aria-hidden />} onClick={requestClose} />
            <DialogTitle className="min-w-0 flex-1 truncate text-title-3">{subject.trim() || title}</DialogTitle>
            <Button
              type="button"
              variant="secondary"

              disabled={busy !== null}
              onClick={() => void saveDraft()}
            >
              {busy === "save" ? t("saving") : t("saveDraft")}
            </Button>
            <Button type="submit" variant="primary" disabled={busy !== null}>
              {busy === "send" ? t("sending") : t("send")}
            </Button>
          </div>

          {error && (
            <div className="border-b border-separator px-4 py-2">
              <InlineMessage tone="error">{te(error as "failed")}</InlineMessage>
            </div>
          )}

          {accounts.length > 1 && (
            <div className={row}>
              <span id={`${formId}-from`} className={rowLabel}>
                {t("from")}
              </span>
              <div className="py-1.5">
                <Select
                  value={accountId}
                  onValueChange={setAccountId}
                  label={t("from")}
                  labelledBy={`${formId}-from`}
                  options={accounts.map((a) => ({ value: a.id, label: a.emailAddress }))}
                />
              </div>
            </div>
          )}
          <div className={row}>
            <label htmlFor={`${formId}-to`} className={rowLabel}>
              {t("to")}
            </label>
            <input
              id={`${formId}-to`}
              className={field}
              value={to}
              onChange={(e) => setTo(e.target.value)}
              inputMode="email"
              autoComplete="email"
              spellCheck={false}
              ref={toField}
              aria-describedby={`${formId}-hint`}
            />
            {!showCc && (
              <button
                type="button"
                className="shrink-0 rounded-sm px-1.5 py-0.5 text-callout text-label-secondary hover:bg-hover hover:text-label"
                onClick={() => setShowCc(true)}
              >
                {t("cc")}/{t("bcc")}
                <span className="sr-only">, {t("showCcBcc")}</span>
              </button>
            )}
          </div>
          <p id={`${formId}-hint`} className="sr-only">
            {t("recipientsHint")}
          </p>
          {showCc && (
            <>
              <div className={row}>
                <label htmlFor={`${formId}-cc`} className={rowLabel}>
                  {t("cc")}
                </label>
                <input
                  id={`${formId}-cc`}
                  className={field}
                  value={cc}
                  onChange={(e) => setCc(e.target.value)}
                  inputMode="email"
                  spellCheck={false}
                />
              </div>
              <div className={row}>
                <label htmlFor={`${formId}-bcc`} className={rowLabel}>
                  {t("bcc")}
                </label>
                <input
                  id={`${formId}-bcc`}
                  className={field}
                  value={bcc}
                  onChange={(e) => setBcc(e.target.value)}
                  inputMode="email"
                  spellCheck={false}
                />
              </div>
            </>
          )}
          <div className={row}>
            <label htmlFor={`${formId}-subject`} className={rowLabel}>
              {t("subject")}
            </label>
            <input
              id={`${formId}-subject`}
              className={field}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              maxLength={998}
            />
          </div>

          <label htmlFor={`${formId}-body`} className="sr-only">
            {t("body")}
          </label>
          <textarea
            id={`${formId}-body`}
            className="min-h-0 flex-1 resize-none bg-transparent px-4 py-3 text-reading text-label outline-none"
            value={text}
            onChange={(e) => setText(e.target.value)}
            ref={bodyField}
            onFocus={(e) => {
              // Replies start above the quoted text, as in Mail.
              if (init.mode === "reply" && e.currentTarget.selectionStart === e.currentTarget.value.length) {
                e.currentTarget.setSelectionRange(0, 0);
                e.currentTarget.scrollTop = 0;
              }
            }}
          />

          <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-separator px-3 py-2">
            <input
              ref={fileInput}
              type="file"
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(e) => {
                const chosen = [...(e.target.files ?? [])];
                setFiles((current) => [...current, ...chosen]);
                e.target.value = "";
              }}
            />
            <Button type="button" variant="plain" size="sm" onClick={() => fileInput.current?.click()}>
              <Paperclip aria-hidden className="size-4" />
              {t("attach")}
            </Button>
            <span
              className={
                totalSize > ATTACHMENT_LIMIT ? "text-callout text-danger-text" : "text-callout text-label-secondary"
              }
            >
              {files.length ? `${formatBytes(totalSize)} · ` : ""}
              {t("attachHint")}
            </span>
            <div className="flex-1" />
            {draftId && (
              <Button
                type="button"
                variant="plain"
                size="sm"
                disabled={busy !== null}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 aria-hidden className="size-4" />
                {t("deleteDraft")}
              </Button>
            )}
            {files.length > 0 && (
              <ul className="flex w-full flex-wrap gap-1.5" aria-label={t("attach")}>
                {files.map((file, index) => (
                  <li
                    key={`${file.name}-${index}`}
                    className="flex items-center gap-1 rounded-sm bg-hover py-0.5 pr-0.5 pl-2 text-callout text-label"
                  >
                    <span className="max-w-48 truncate">{file.name}</span>
                    <span className="text-label-secondary">{formatBytes(file.size)}</span>
                    <button
                      type="button"
                      aria-label={t("remove", { name: file.name })}
                      className="inline-flex size-6 items-center justify-center rounded-sm text-label-secondary hover:bg-hover hover:text-label"
                      onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}
                    >
                      <X aria-hidden className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </form>

        <AlertDialog
          open={confirmClose}
          onOpenChange={setConfirmClose}
          title={t("discardTitle")}
          description={t("discardDescription")}
          cancelLabel={t("cancel")}
          action={{ label: t("saveDraft"), onSelect: () => void saveDraft(true) }}
          secondaryAction={
            draftId
              ? { label: t("deleteDraft"), variant: "destructive", onSelect: () => void deleteDraft() }
              : { label: t("dontSave"), onSelect: onClose }
          }
        />
        <AlertDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={t("deleteDraftTitle")}
          description={t("deleteDraftDescription")}
          cancelLabel={t("cancel")}
          action={{ label: t("deleteDraft"), variant: "destructive", onSelect: () => void deleteDraft() }}
        />
      </DialogContent>
    </Dialog>
  );
}
