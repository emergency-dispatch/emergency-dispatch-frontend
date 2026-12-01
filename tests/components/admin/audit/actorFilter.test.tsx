import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ActorFilter, type ActorOption } from '@/components/admin/audit/ActorFilter';
import { ActorCell } from '@/components/admin/audit/ActorCell';
import { accountAdminService } from '@/services/admin/accountAdminService';
import { t } from '../../../setup/render';

vi.mock('@/services/admin/accountAdminService', () => ({ accountAdminService: { searchUsers: vi.fn() } }));

const search = vi.mocked(accountAdminService.searchUsers);

function Harness({ initial = null, onChange }: { initial?: ActorOption | null; onChange?: (v: ActorOption | null) => void }) {
  const [value, setValue] = useState<ActorOption | null>(initial);
  return (
    <ActorFilter
      value={value}
      onChange={(v) => {
        setValue(v);
        onChange?.(v);
      }}
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  search.mockResolvedValue([
    { id: 'u1', fullName: 'Lan Operator', email: 'lan@resq.vn', role: 'Operator' },
    { id: 'u2', fullName: '', email: 'admin@resq.vn', role: 'Admin' },
  ] as never);
});

describe('ActorFilter', () => {
  it('gõ < 2 ký tự → chưa tìm; đủ → tìm tài khoản, chọn → thẻ tên (lọc actorId)', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const input = screen.getByRole('combobox');
    await userEvent.type(input, 'l');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await userEvent.type(input, 'a');
    await waitFor(() => expect(search).toHaveBeenCalledWith('la'));
    const options = await screen.findAllByRole('option');
    expect(options[0]).toHaveTextContent('Lan Operator');
    expect(options[0]).toHaveTextContent(`${t('admin.monitoring.audit.actorRole.Operator')} · lan@resq.vn`);
    // Không có họ tên → dùng email.
    expect(options[1]).toHaveTextContent('admin@resq.vn');
    await userEvent.click(screen.getByRole('button', { name: /Lan Operator/ }));
    expect(onChange).toHaveBeenCalledWith({ id: 'u1', label: 'Lan Operator' });
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getByText('Lan Operator')).toBeInTheDocument();
  });

  it('không có kết quả / lỗi tìm', async () => {
    search.mockResolvedValueOnce([]);
    render(<Harness />);
    await userEvent.type(screen.getByRole('combobox'), 'zz');
    expect(await screen.findByText(t('admin.monitoring.audit.actorFilter.noResult'))).toBeInTheDocument();
    search.mockRejectedValueOnce(new Error('Mất kết nối'));
    await userEvent.type(screen.getByRole('combobox'), 'z');
    expect(await screen.findByText('Mất kết nối')).toBeInTheDocument();
  });

  it('đã chọn → nút bỏ lọc', async () => {
    const onChange = vi.fn();
    render(<Harness initial={{ id: 'u1', label: 'Lan Operator' }} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: t('admin.monitoring.audit.actorFilter.clear') }));
    expect(onChange).toHaveBeenCalledWith(null);
    expect(screen.getByRole('combobox')).toBeInTheDocument();
  });
});

describe('ActorCell', () => {
  it('có tài khoản → bấm tên để lọc theo người đó (không lan ra dòng)', async () => {
    const onFilterActor = vi.fn();
    const onRow = vi.fn();
    render(
      <div onClick={onRow}>
        <ActorCell entry={{ actorId: 'u1', actorName: 'Lan Operator', actorRole: 'Operator' }} onFilterActor={onFilterActor} />
      </div>,
    );
    const btn = screen.getByRole('button', { name: /Lan Operator/ });
    expect(btn).toHaveAttribute('title', t('admin.monitoring.audit.actorFilter.filterBy', { name: 'Lan Operator' }));
    await userEvent.click(btn);
    expect(onFilterActor).toHaveBeenCalledWith({ id: 'u1', label: 'Lan Operator' });
    expect(onRow).not.toHaveBeenCalled();
    expect(screen.getByText(t('admin.monitoring.audit.actorRole.Operator'))).toBeInTheDocument();
  });

  it('AI / Hệ thống không có tài khoản → chỉ hiện chữ, tên mã vai trò đổi sang nhãn dễ đọc', () => {
    render(<ActorCell entry={{ actorId: null, actorName: 'AI_AutoDispatch', actorRole: 'AI_AutoDispatch' }} onFilterActor={vi.fn()} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText(t('admin.monitoring.audit.actorName.AI_AutoDispatch'))).toBeInTheDocument();
    expect(screen.getByText(t('admin.monitoring.audit.actorRole.AI_AutoDispatch'))).toBeInTheDocument();
  });
});
