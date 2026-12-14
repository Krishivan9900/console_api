import { Queue } from 'bullmq';
import { getRedisQueueConnection } from '@surefy/config/redis.config'


export interface ContactImportJobData {
  kind?: 'contact';
  jobId: string; // Import job ID from database
  userId:string,
  companyId:string
  filePath: string;
  fileKey?: string;
  originalFileName?: string;
  listName: string;
  options: {
    phoneColumn?: string;
    nameColumn?: string;
    emailColumn?: string;
    countryCodeColumn?:string
    tagIds?: string[];
  };
}

export interface FpoLeadImportJobData {
  kind: 'fpo_leads';
  jobId: string;
  phoneNumberId: string;
  uploadingFpoPhone: string;
  // Workers may run on another node without access to the API's upload directory.
  fileBase64: string;
  document?: { id: string; filename?: string; mime_type?: string };
  expectedSession?: { id: string; current_node_id: string };
}

export type ExcelImportJobData = ContactImportJobData | FpoLeadImportJobData;

let queue: Queue<ExcelImportJobData> | undefined;

export function getContactImportQueue(): Queue<ExcelImportJobData> {
  if (!queue) {
    queue = new Queue<ExcelImportJobData>('contact-import', {
      connection: getRedisQueueConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 8000,
        },
        removeOnComplete: {
          age: 24 * 3600,
          count: 100,
        },
        removeOnFail: {
          age: 7 * 24 * 3600,
        },
      },
    });
    queue.on('error', () => undefined);
  }

  return queue;
}
