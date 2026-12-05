-- INU-73: the category of a library document says where the app shows it (INU-70, INU-72).
-- docs/modelo-de-dados.md in inutri, "Documents, consent and requests" and "Access rules" (Document category).
-- recipe: Nutrição; tool: Hábitos; document: with the support documents. Existing rows get document.
-- Access does not change: the library rules (INU-63) already let only the professional write, with the second step,
-- and the patient read only the documents ticked for her. Changing the category does not touch updated_at.

create type public.document_category as enum ('document', 'recipe', 'tool');

alter table public.library_documents
  add column category public.document_category not null default 'document';
