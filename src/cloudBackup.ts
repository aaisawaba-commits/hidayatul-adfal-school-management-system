import { supabase } from './supabase';

const BUCKET = 'hidayatul-adfal-cloud-backups';
const KEEP_CLOUD_BACKUPS = 30;

export type CloudBackupInfo = {
  name: string;
  path: string;
  createdAt: string;
};

const localDateKey = () => {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return year + '-' + month + '-' + day;
};

export const listCloudBackups = async (userId: string): Promise<CloudBackupInfo[]> => {
  if (!userId) throw new Error('Sign in as the School Owner to view cloud backups.');
  const { data, error } = await supabase.storage.from(BUCKET).list(userId, {
    limit: 100,
    sortBy: { column: 'name', order: 'desc' },
  });
  if (error) {
    if (/bucket not found|not found/i.test(error.message)) {
      throw new Error('Cloud storage is not set up yet. Complete the one-time Supabase Cloud Backup setup first.');
    }
    throw new Error(error.message || 'Could not list cloud backups.');
  }
  return (data || [])
    .filter(item => item.name.endsWith('.json'))
    .map(item => ({
      name: item.name,
      path: userId + '/' + item.name,
      createdAt: item.updated_at || item.created_at || new Date().toISOString(),
    }))
    .sort((a, b) => b.name.localeCompare(a.name));
};

export const saveCloudBackup = async (userId: string, payload: unknown): Promise<void> => {
  if (!userId) throw new Error('Sign in as the School Owner before creating a cloud backup.');
  const name = localDateKey() + '.json';
  const path = userId + '/' + name;
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, {
    contentType: 'application/json',
    upsert: true,
    cacheControl: '0',
  });
  if (error) {
    if (/bucket not found|not found/i.test(error.message)) {
      throw new Error('Cloud backup storage has not been created yet. Run the supplied Supabase setup SQL first.');
    }
    throw new Error(error.message || 'Cloud backup upload failed.');
  }

  const backups = await listCloudBackups(userId);
  const expired = backups.slice(KEEP_CLOUD_BACKUPS);
  if (expired.length) {
    const { error: removeError } = await supabase.storage.from(BUCKET).remove(expired.map(item => item.path));
    if (removeError) {
      // A successful upload remains useful even if old-copy cleanup needs another attempt.
      console.warn('Old cloud backup cleanup will be retried later:', removeError.message);
    }
  }
};

export const downloadCloudBackup = async (userId: string, path: string): Promise<any> => {
  if (!userId || !path.startsWith(userId + '/')) {
    throw new Error('This cloud backup does not belong to the signed-in School Owner.');
  }
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) throw new Error(error?.message || 'Could not download the selected cloud backup.');
  const parsed = JSON.parse(await data.text());
  if (parsed?.format !== 'hidayatul-adfal-school-backup' || ![1, 2, 3, 4].includes(Number(parsed?.version)) || !parsed?.tables) {
    throw new Error('The selected cloud file is not a supported Hidayatul Adfal school backup.');
  }
  return parsed;
};
