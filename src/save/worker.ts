import { Parser } from '@etothepii/satisfactory-file-parser';
import { extractGame } from './extract';
import type { SavedGame } from './types';

export type WorkerAnswer = { game: SavedGame } | { error: string };

// Reading a save takes a second or more, so it happens away from the page. Nothing of it leaves the browser.
self.onmessage = (e: MessageEvent<ArrayBuffer>) => {
  let answer: WorkerAnswer;
  try {
    answer = { game: extractGame(Parser.ParseSave('save', e.data)) };
  } catch (error) {
    answer = { error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(answer);
};
