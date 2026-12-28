/**
 * The fixed set of recording channels for a procedure.
 *
 * Kept in sync by hand with `backend/app/channels.py`. The backend test
 * `tests/test_channels_in_sync.py` parses this file and fails if the values
 * or their order drift apart -- both sides address the same directories, so a
 * mismatch means media written where the other side never looks.
 *
 * Values are the on-disk directory names: lowercase and hyphenated, so they
 * are stable across case-insensitive Windows and case-sensitive Linux storage.
 */

export const channelValues = {
  UGI: 'ugi',
  COLONOSCOPY: 'colonoscopy',
  BIOPSY: 'biopsy',
  // Fourth channel, purpose not yet decided. Renaming this value later is a
  // storage migration, not just a code change -- see docs/storage.md.
  CHANNEL_4: 'channel-4',
} as const;

export type Channel = (typeof channelValues)[keyof typeof channelValues];

/**
 * Every procedure gets a directory for every channel, used or not, so that an
 * unused channel and a missing one are the same thing to the report builder.
 */
export const allChannels: readonly Channel[] = Object.values(channelValues);

export const channelLabels: Record<Channel, string> = {
  [channelValues.UGI]: 'UGI',
  [channelValues.COLONOSCOPY]: 'Colonoscopy',
  [channelValues.BIOPSY]: 'Biopsy',
  [channelValues.CHANNEL_4]: 'Channel 4',
};
