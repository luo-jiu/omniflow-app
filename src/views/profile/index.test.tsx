import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { CompactModal } from '@/components/ui/compact-modal';
import { I18nProvider } from '@/shared/i18n/react';
import ProfilePage from './index';

const { update, user } = vi.hoisted(() => ({
  update: vi.fn(),
  user: { id: 22, nickname: 'River', username: 'river', email: 'river@example.invalid' },
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user, setUserInfo: vi.fn() }) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@/features/user/services/user.api', () => ({
  fetchCurrentUserProfile: async () => user,
  updateCurrentUserProfile: update,
}));
vi.mock('@douyinfe/semi-icons', () => ({ IconCrossStroked: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({
  Avatar: 'span', Button: 'button', Input: 'input', Modal: 'dialog', Toast: { success: vi.fn() },
}));

let view: ReactTestRenderer;
afterEach(() => {
  act(() => view?.unmount());
  vi.clearAllMocks();
});

it('keeps the saved identity visible while editing the display name', async () => {
  await act(async () => { view = create(<ProfilePage />); });
  const { root } = view;
  expect(root.findByProps({ title: '邮箱（暂不可修改）' }).children).toEqual([user.email]);
  act(() => root.findByProps({ className: 'profile-input' }).props.onChange(' Spring '));
  expect(root.findByType('h2').children).toEqual(['River']);
  update.mockResolvedValueOnce({ ...user, nickname: 'Spring' });
  await act(async () => { await root.findByProps({ children: '保存昵称' }).props.onClick(); });
  expect(update).toHaveBeenCalledWith({ nickname: 'Spring' });
  expect(root.findByType('h2').children).toEqual(['Spring']);
});

it.each([
  ['zh-CN', '修改密码', '输入旧密码', '输入新密码'],
  ['en-US', 'Change password', 'Enter your current password', 'Enter a new password'],
] as const)('labels both password fields in %s and clears them on cancel', async (locale, action, current, next) => {
  await act(async () => { view = create(<I18nProvider locale={locale}><ProfilePage /></I18nProvider>); });
  const { root } = view;
  const open = () => act(() => root.findByProps({ children: action }).props.onClick());
  open();
  const modal = root.findByType(CompactModal);
  expect(modal.props.visible).toBe(true);
  const fields = modal.findAllByProps({ mode: 'password' });
  expect(fields.map(field => field.props.placeholder)).toEqual([current, next]);
  expect(modal.findAllByType('label').map(label => label.props.htmlFor)).toEqual(fields.map(field => field.props.id));
  act(() => fields.forEach(field => field.props.onChange('draft')));
  act(() => modal.props.onCancel());
  expect(modal.props.visible).toBe(false);
  open();
  expect(modal.findAllByProps({ mode: 'password' }).map(field => field.props.value)).toEqual(['', '']);
});
