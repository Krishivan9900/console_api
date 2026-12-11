import * as fs from 'node:fs';
import { uploadDirectory } from '../../runtime/temporaryFiles';
import { BackgroundJob, ContinueJob, yieldIfNeeded } from '../types';
import { ContactImportJobData, ExcelImportJobData } from '../contactImport.queue';
import { processFpoLeadImport, failFpoLeadImport } from '../../app/services/fpoLeadImport.service';
import ImportJobModel from '@surefy/console/models/importJob.model';
import ContactModel from '@surefy/console/models/contact.model';
import ContactListModel from '@surefy/console/models/contactList.model';
import ContactListRelationModel from '@surefy/console/models/contactListRelation.model';
import ContactTagRelationModel from '@surefy/console/models/contactTagRelation.model';
import ContactTagModel from '@surefy/console/models/contactTag.model';
import XLSXParserService from '@surefy/console/services/xlsxParser.service';
import * as path from 'path';
import { normalizePhoneNumber } from "@surefy/console/utils"

const BATCH_SIZE = 500; // Process 500 contacts at a time

export async function processContactImport(job: BackgroundJob<ContactImportJobData>) {
  const { jobId, userId, companyId, listName, options } = job.data;
  let filePath = job.data.filePath;
  if (job.data.fileBase64) {
    const directory = uploadDirectory('imports');
    fs.mkdirSync(directory, { recursive: true });
    filePath = path.join(directory, path.basename(filePath));
    fs.writeFileSync(filePath, Buffer.from(job.data.fileBase64, 'base64'));
  }
  console.log(`[Job ${jobId}] Processing contact import from file: ${filePath}`);

  try {
    console.log(`[Job ${jobId}] Starting contact import processing`);

    const previous = await ImportJobModel.findById(jobId);
    if (previous?.status === 'completed') return previous.result;
    // Update job status to processing
    await ImportJobModel.updateStatus(jobId, 'processing');

    // Validate and parse file
    const validation = await XLSXParserService.validateFile(filePath);
    if (!validation.valid) {
      throw new Error(`Invalid XLSX file: ${validation.errors.join(', ')}`);
    }

    // Parse all contacts from file
    const parseResult = await XLSXParserService.parseContactsFromFile(
      filePath,
      options.phoneColumn,
      options.nameColumn,
      options.emailColumn,
      options.countryCodeColumn
    );

    console.log(`Contacts Results ${JSON.stringify(parseResult)}`);

    console.log(`[Job ${jobId}] Parsed ${parseResult.contacts.length} contacts from file`);

    // Create contact list
    const list = (previous?.list_id ? await ContactListModel.findById(previous.list_id) : null) || await ContactListModel.create({
      user_id: userId,
      company_id: companyId,
      name: listName,
      file_name: path.basename(filePath),
      file_path: filePath,
      file_headers: parseResult.headers,
      total_contacts: parseResult.contacts.length,
      valid_contacts: parseResult.valid,
      invalid_contacts: parseResult.invalid,
    });

    // Update job with list_id and total rows
    await ImportJobModel.update(jobId, {
      list_id: list.id,
      total_rows: parseResult.contacts.length,
      file_headers: parseResult.headers,
    });

    console.log(`[Job ${jobId}] Created list: ${list.id}`);

    // Process contacts in batches
    const totalContacts = parseResult.contacts.length;
    const batchSize = job.shouldYield ? 1 : BATCH_SIZE;

    let successfulCount = previous?.successful_rows || 0;
    let failedCount = previous?.failed_rows || 0;
    let skippedCount = previous?.skipped_rows || 0;
    const allErrors: any[] = previous?.errors || [];

    for (let start = previous?.processed_rows || 0; start < totalContacts; start += batchSize) {
      yieldIfNeeded(job);
      const end = Math.min(start + batchSize, totalContacts);
      const batch = parseResult.contacts.slice(start, end);

      console.log(`[Job ${jobId}] Processing contacts ${start}-${end}`);

      // Process each contact in the batch
      for (const contactData of batch) {
        try {

          /**
           * Normalize phone number
           * Example:
           * 9876543210 + IN => +919876543210
           */
          const normalizedPhone = normalizePhoneNumber(
            contactData.phone_number,
            contactData.country_code || "IN"
          );

          // Invalid phone number
          if (!normalizedPhone) {

            failedCount++;

            allErrors.push({
              phone_number: contactData.phone_number,
              error: "Invalid phone number",
              row: start + batch.indexOf(contactData) + 1,
            });

            continue;
          }

          /**
           * Replace original phone with normalized phone
           */
          const formattedPhone = normalizedPhone.number;

          /**
           * Check existing contact
           */
          let contact = await ContactModel.findByPhone(
            userId,
            formattedPhone
          );

          /**
           * UPDATE EXISTING CONTACT
           */
          if (contact) {

            contact = await ContactModel.update(contact.id, {

              name:
                contactData.attributes?.name ||
                contactData.name ||
                contact.name,

              email:
                contactData.email ||
                contact.email,

              phone_number: formattedPhone,

              country_code:
                normalizedPhone.countryCode,

              attributes: {
                ...contact.attributes,
                ...contactData.attributes,

                imported_country:
                  normalizedPhone.country,

                imported_phone:
                  formattedPhone,
              },
            });

          }

          /**
           * CREATE NEW CONTACT
           */
          else {

            contact = await ContactModel.create({

              user_id: userId,

              company_id: companyId,

              name:
                contactData.attributes?.name ||
                contactData.name ||
                "",

              email:
                contactData.email || null,

              phone_number: formattedPhone,

              country_code:
                normalizedPhone.countryCode,

              attributes: {
                ...contactData.attributes,

                imported_country:
                  normalizedPhone.country,

                imported_phone:
                  formattedPhone,
              },
            });
          }

          /**
           * Add contact to imported list
           */
          await ContactListRelationModel.addContactToList(
            contact.id,
            list.id
          );

          /**
           * Add tags
           */
          if (
            options.tagIds &&
            options.tagIds.length > 0
          ) {

            await ContactTagRelationModel.bulkAddTags(
              userId,
              contact.id,
              options.tagIds
            );

            /**
             * Increment tag counts
             */
            for (const tagId of options.tagIds) {

              await ContactTagModel.incrementContactCount(
                tagId
              );
            }
          }

          successfulCount++;

        } catch (error: any) {

          console.error(
            `[Job ${jobId}] Error processing contact ${contactData.phone_number}:`,
            error
          );

          failedCount++;

          allErrors.push({
            phone_number: contactData.phone_number,
            error: error.message,
            row: start + batch.indexOf(contactData) + 1,
          });
        }
      }

      // Update progress after each batch
      const processedRows = end;
      await ImportJobModel.updateProgress(jobId, {
        processed_rows: processedRows,
        successful_rows: successfulCount,
        failed_rows: failedCount,
        skipped_rows: skippedCount,
        errors: allErrors.slice(-100), // Keep last 100 errors
      });

      // Update job progress percentage
      const progressPercentage = Math.round((processedRows / totalContacts) * 100);
      await job.updateProgress(progressPercentage);

      console.log(`[Job ${jobId}] Progress: ${progressPercentage}% (${processedRows}/${totalContacts})`);
    }

    // Update list with final counts
    await ContactListModel.update(list.id, {
      valid_contacts: successfulCount,
      invalid_contacts: failedCount,
    });

    // Mark job as completed
    const result = {
      list_id: list.id,
      list_name: listName,
      imported: successfulCount,
      failed: failedCount,
      skipped: skippedCount,
      total: totalContacts,
      errors: allErrors.slice(0, 50), // Return first 50 errors in result
    };

    await ImportJobModel.markAsCompleted(jobId, result);

    console.log(`[Job ${jobId}] Completed successfully. Imported: ${successfulCount}, Failed: ${failedCount}`);

    return result;
  } catch (error: any) {
    if (error instanceof ContinueJob) throw error;
    console.error(`[Job ${jobId}] Fatal error:`, error);

    // Mark job as failed
    await ImportJobModel.markAsFailed(jobId, error);

    throw error; // Re-throw to let BullMQ handle retry logic
  }
}


export async function processExcelImport(job: BackgroundJob<ExcelImportJobData>) {
  if (job.data.kind === 'fpo_leads') {
    try {
      return await processFpoLeadImport(job.data, async progress => {
        await job.updateProgress(progress);
        yieldIfNeeded(job);
      });
    } catch (error: any) {
      if (!(error instanceof ContinueJob) && job.attemptsMade + 1 >= (job.opts.attempts || 1)) {
        await failFpoLeadImport(job.data, error);
      }
      throw error;
    }
  }
  return processContactImport(job as BackgroundJob<ContactImportJobData>);
}
