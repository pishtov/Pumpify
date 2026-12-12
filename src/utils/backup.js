import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

// Shared plumbing for the backup files. Workout and nutrition data are
// exported to separate files; each file names its kind so one can't be
// imported as the other.
export const BACKUP_KINDS = {
  workouts: 'workouts',
  nutrition: 'nutrition',
};

// Writes payload as pretty JSON to a temp file and opens the share sheet.
// fileLabel becomes part of the file name, e.g. "pumpify-nutrition-...".
export async function shareBackupFile(fileLabel, payload, dialogTitle) {
  const file = new File(Paths.cache, `pumpify-${fileLabel}-${Date.now()}.json`);
  file.create();
  file.write(JSON.stringify(payload, null, 2));

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle });
  } else {
    return file.uri;
  }
  return null;
}

// Lets the user pick a JSON file and returns it parsed, or null if they
// cancelled.
export async function pickBackupFile() {
  const result = await DocumentPicker.getDocumentAsync({ type: 'application/json' });
  if (result.canceled) return null;
  const text = await new File(result.assets[0].uri).text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('This file is not a valid Pumpify backup.');
  }
}
