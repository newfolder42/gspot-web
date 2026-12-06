import { createCurrency, setCurrencyStatus } from '@/actions/currencies';
import ActionForm from '@/components/action-form';
import CreateModal from '@/components/create-modal';
import StatusToggle from '@/components/status-toggle';
import { DataGrid, Field, inputClass, PageHeader } from '@/components/ui';
import { getCurrencies } from '@/lib/currencies';
import { formatDateTime } from '@/lib/dates';

export const dynamic = 'force-dynamic';

export default async function CurrenciesPage() {
  const currencies = await getCurrencies();

  return (
    <>
      <PageHeader title="ვალუტები" count={currencies.length}>
        <CreateModal label="დამატება" title="ახალი ვალუტა">
          <ActionForm action={createCurrency}>
            <Field label="Alias" required>
              <input name="alias" required maxLength={40} placeholder="kula" className={inputClass} />
            </Field>
            <Field label="სახელი" required>
              <input name="name" required maxLength={60} className={inputClass} />
            </Field>
            <Field label="რიგითობა">
              <input name="sortOrder" type="number" step={1} defaultValue={10} className={inputClass} />
            </Field>
          </ActionForm>
        </CreateModal>
      </PageHeader>

      <DataGrid
        rows={currencies}
        rowKey={(c) => c.id}
        columns={[
          { header: 'ID', cell: (c) => c.id },
          { header: 'Alias', cell: (c) => <span className="font-mono text-xs">{c.alias}</span> },
          { header: 'სახელი', cell: (c) => c.name },
          {
            header: 'სტატუსი',
            cell: (c) => (
              <StatusToggle label={`ვალუტა ${c.alias}`} status={c.status} action={setCurrencyStatus.bind(null, c.id)} />
            ),
          },
          { header: 'მფლობელები', cell: (c) => c.holder_count },
          { header: 'მიმოქცევაში', cell: (c) => Number(c.in_circulation).toLocaleString() },
          { header: 'შეთავაზებები', cell: (c) => c.offer_count },
          { header: 'რიგითობა', cell: (c) => c.sort_order },
          { header: 'თარიღი', cell: (c) => formatDateTime(c.created_at), className: 'whitespace-nowrap' },
        ]}
      />
    </>
  );
}
