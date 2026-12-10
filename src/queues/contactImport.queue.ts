import { Queue } from 'bullmq';
import { redisConnection } from '@surefy/config/redis.config'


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

export const contactImportQueue = new Queue<ExcelImportJobData>('contact-import', {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 8000,
    },
    removeOnComplete: {
      age: 24 * 3600, // Keep completed jobs for 24 hours
      count: 100, // Keep max 100 completed jobs
    },
    removeOnFail: {
      age: 7 * 24 * 3600, // Keep failed jobs for 7 days
    },
  },
});

contactImportQueue.on('error', (error) => {
  console.error('Contact Import Queue Error:', error.message);
});
