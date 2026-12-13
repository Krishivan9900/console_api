const fs = require('node:fs');
const path = require('node:path');

// Reuse the maintained worker/queue definitions when repairing an existing API.
// This generates a template only; it does not create or update AWS resources.
const root = path.resolve(__dirname, '..');
const template = JSON.parse(fs.readFileSync(path.join(root, 'template.json'), 'utf8'));
const apiStatements = template.Resources.ApiFunction.Properties.Policies[0].Statement;
// AWS CLI packaging resolves per-function paths before the SAM Globals transform.
template.Resources.WorkerFunction.Properties.CodeUri = '.lambda-package/';
delete template.Globals.Function.CodeUri;
template.Description = 'Background jobs for an existing Console API Lambda. Keeps the API function and its public endpoint outside this stack.';
delete template.Parameters.ApiConcurrency;
template.Parameters.ExistingApiRoleName = {
  Type: 'String', AllowedPattern: '[\\w+=,.@-]+',
  Description: 'Name (not ARN or path) of the existing API Lambda execution role.',
};
for (const name of ['ApiFunction', 'ApiLogs', 'HttpAccessLogs', 'ConsoleHttpApi',
  'SchedulerFunction', 'SchedulerLogs', 'SchedulerFailures']) delete template.Resources[name];
delete template.Outputs.ApiUrl;
delete template.Outputs.HealthUrl;
template.Resources.ExistingApiJobPolicy = {
  Type: 'AWS::IAM::Policy',
  Properties: {
    PolicyName: { 'Fn::Sub': '${AWS::StackName}-api-jobs' },
    Roles: [{ Ref: 'ExistingApiRoleName' }],
    PolicyDocument: {
      Version: '2012-10-17',
      Statement: [...apiStatements, {
        'Fn::If': ['HasSecretKmsKey', {
          Effect: 'Allow', Action: ['kms:Decrypt'], Resource: { Ref: 'SecretKmsKeyArn' },
        }, { Ref: 'AWS::NoValue' }],
      }],
    },
  },
};
for (const [key, resource] of Object.entries({
  CONTACT_IMPORT_QUEUE_URL: 'ContactImportQueue', CAMPAIGN_QUEUE_URL: 'CampaignQueue',
  BULK_MESSAGE_QUEUE_URL: 'BulkMessageQueue', WEBHOOK_QUEUE_URL: 'WebhookQueue',
  JOB_STATE_TABLE: 'JobStateTable', JOB_PAYLOAD_BUCKET: 'JobPayloadBucket',
})) {
  template.Outputs[key.replaceAll('_', '')] = {
    Description: 'Existing API environment variable: ' + key,
    Value: { Ref: resource },
  };
}
const output = path.join(root, 'template-existing-lambda.json');
fs.writeFileSync(output, JSON.stringify(template, null, 2) + '\n');
console.log('Prepared', output);
