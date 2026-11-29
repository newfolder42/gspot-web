import { addApprover } from '@/actions/approvers';
import ActionForm from '@/components/action-form';
import ApproverChips from '@/components/approver-chips';
import CreateModal from '@/components/create-modal';
import { DataGrid, Field, inputClass, PageHeader } from '@/components/ui';
import { getCharacterApprovers, type CharacterApproversRow } from '@/lib/offers';

export const dynamic = 'force-dynamic';

function approversCell(c: CharacterApproversRow) {
  return (
    <div className="space-y-2">
      <ApproverChips characterId={c.id} characterName={c.name} approvers={c.approvers} />
      <CreateModal label="დამატება" title={`დამდასტურებელი - ${c.name}`}>
        <ActionForm action={addApprover}>
          <input type="hidden" name="characterId" value={c.id} />
          <Field label="მომხმარებელი" required hint="სახელი ან ID. უნდა იყოს ამ საბზონის აქტიური წევრი">
            <input name="user" required className={inputClass} />
          </Field>
        </ActionForm>
      </CreateModal>
    </div>
  );
}

export default async function ApproversPage() {
  const characters = await getCharacterApprovers();

  return (
    <>
      <PageHeader title="დამდასტურებლები" count={characters.length} />

      <p className="mb-4 text-sm text-zinc-500 dark:text-zinc-400">
        მოთხოვნას ადასტურებს პერსონაჟის სიაში მყოფი ან საბზონის მფლობელი და ადმინი. საკუთარ მოთხოვნას ვერავინ
        ადასტურებს.
      </p>

      <DataGrid
        rows={characters}
        rowKey={(c) => c.id}
        columns={[
          {
            header: 'პერსონაჟი',
            cell: (c) => (
              <div>
                <div className="font-medium">{c.name}</div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">{c.zone_name}</div>
              </div>
            ),
          },
          { header: 'დასადასტურებელი შეთავაზებები', cell: (c) => c.manual_offers },
          { header: 'ელოდება', cell: (c) => c.waiting },
          { header: 'დამდასტურებლები', cell: approversCell },
          {
            header: 'მფლობელი და ადმინები',
            cell: (c) =>
              c.staff.length === 0 ? (
                <span className="text-xs text-red-600 dark:text-red-400">არ ჰყავს</span>
              ) : (
                <span className="text-xs">{c.staff.map((a) => `'${a}`).join(', ')}</span>
              ),
          },
        ]}
      />
    </>
  );
}
