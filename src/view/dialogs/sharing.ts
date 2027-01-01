import { ownAddress } from '../../planner/address';
import type { ViewContext } from '../context';

/** Sending a plan to someone else, or all plans to another browser. */
export function buildShare({ planner, state }: ViewContext) {
  const { shareCode: code, shareNote: note, dialog } = state;
  const isAll = dialog === 'shareAll';
  const isLink = !isAll && !!ownAddress();
  const explain = () => {
    if (isAll)
      return 'Keep this text somewhere safe. To get everything back, paste it under Plans, Open a link or file.';
    if (isLink) return 'Opens as a copy. Later changes need a new link.';
    return "The planner isn't on its own web address yet, so this copies the plan as text. To open it, paste it under Plans, Open a link or file.";
  };
  const canSend = isLink && !!code && typeof navigator.share === 'function';
  return {
    title: isAll ? 'Copy everything' : 'Share this plan',
    text: explain(),
    code,
    note,
    copyLabel: isLink ? 'Copy link' : 'Copy text',
    /** @param field shows the code. Older browsers copy from there. */
    copy: async (field: HTMLInputElement | null) => {
      planner.setState({ shareNote: await copyText(code, field) });
    },
    send: canSend
      ? () => {
          // Closing the system's share sheet counts as an error, but nothing is wrong.
          navigator.share({ title: planner.planName, url: code }).catch(() => {});
        }
      : null,
  };
}

/** @returns what to say about it */
export async function copyText(text: string, field: HTMLInputElement | null) {
  const copied = 'Copied.';
  try {
    await navigator.clipboard.writeText(text);
    return copied;
  } catch {
    // Not allowed inside another page. The old way still can be.
    field?.focus();
    field?.select();
    try {
      if (field && document.execCommand('copy')) return copied;
    } catch {
      /* The person can still do it. */
    }
    return 'Press Ctrl+C or Cmd+C to copy the selected text.';
  }
}

export function buildOpenPlan({ planner, state }: ViewContext) {
  const { library } = planner;
  const isInvite = state.dialog === 'invite';
  const isBackup = !isInvite && state.page === 'settings';
  /** Pasting works for invites too, where plans can be shared. */
  const hint = planner.sharing ? 'Plan link, invite link or text' : 'Plan link or text';
  return {
    title: isInvite ? 'Join a shared world' : isBackup ? 'Open a backup' : 'Open a link or file',
    isBackup,
    hasFile: !isInvite,
    isBusy: state.isOpeningWorld,
    hint: isInvite ? 'Invite link' : hint,
    text: state.openText,
    error: state.openError,
    type: (text: string) => planner.setState({ openText: text, openError: '' }),
    open: () => void library.openText(planner.state.openText),
    openFile: (file: File) => void library.openFile(file),
  };
}
