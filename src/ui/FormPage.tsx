import type { ReactNode } from 'react';
import { Form, Link, useNavigation } from 'react-router';
import { FormSection } from './FormTemplate';
import { PageHeader, type BreadcrumbItem } from './PageHeader';

/**
 * The create form of a list screen, on its own full-width page (`<list>/new`): header with Cancel
 * (back to the list) and Save, and the fields in one form section. The action redirects to the list
 * the form was opened from.
 */
export function FormPage({
  breadcrumb,
  title,
  listUrl,
  formId,
  saveLabel,
  sectionTitle,
  hasErrors = false,
  after,
  children,
}: {
  breadcrumb: BreadcrumbItem[];
  title: string;
  listUrl: string;
  formId: string;
  saveLabel: string;
  sectionTitle: string;
  hasErrors?: boolean;
  /** More form sections under the main one (they are part of the same form). */
  after?: ReactNode;
  children: ReactNode;
}) {
  const busy = useNavigation().state === 'submitting';
  return (
    <>
      <PageHeader
        breadcrumb={breadcrumb}
        title={title}
        action={
          <>
            <Link to={listUrl} className="button">
              Cancel
            </Link>
            <button type="submit" form={formId} className="button button--primary" disabled={busy}>
              {busy ? 'Saving…' : saveLabel}
            </button>
          </>
        }
      />
      {hasErrors && (
        <p className="field__error" role="alert">
          Not saved. Check the fields marked below.
        </p>
      )}
      <Form method="post" id={formId} noValidate>
        <FormSection title={sectionTitle} columns={2}>
          {children}
        </FormSection>
        {after}
      </Form>
    </>
  );
}
