import { codeIn, LINK_TOKEN } from '../plan/shareCode';

/** The planner's own address, or null inside another page or in a file, where a link would lead nowhere. */
export const ownAddress = () => {
  try {
    return window.top === window.self && /^https?:$/.test(location.protocol) ? location.href.split('#')[0] : null;
  } catch {
    return null;
  }
};

/** Comes before the key to shared plans. */
export const INVITE_TOKEN = 'join=';

/** Puts a plan link that was pasted into the address, in the place of the dialog it was pasted in. */
export const showLink = (text: string) => {
  try {
    history.replaceState(null, '', `#${LINK_TOKEN}${codeIn(text)}`);
  } catch {
    /* Not allowed inside another page. */
  }
};

/** Takes a plan or an invite out of the address, so that a reload doesn't open it again. */
export const clearLink = (token = LINK_TOKEN) => {
  if (!location.hash.includes(token)) return;
  try {
    history.replaceState(null, '', location.pathname + location.search);
  } catch {
    /* Not allowed inside another page, and not needed there either. */
  }
};
