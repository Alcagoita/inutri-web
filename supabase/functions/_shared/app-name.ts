// The sender name of every email (INU-117). It is the app's name from config/app.properties, the only place with the
// name: Edge Functions cannot read that file once deployed, so this copy stays tied to it by web/src/emails.test.ts,
// which also checks sender_name in supabase/config.jsonc. Change the name in config/app.properties and here together.
export const APP_NAME = 'inutri'
