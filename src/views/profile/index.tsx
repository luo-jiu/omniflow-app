import { useI18n } from '@/shared/i18n/react';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Avatar, Button, Input, Toast } from '@douyinfe/semi-ui';
import { CompactModal } from '@/components/ui/compact-modal';
import { useWorkspaceModalHost } from '@/components/ui/use-workspace-modal-host';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import {
  fetchCurrentUserProfile,
  updateCurrentUserProfile,
  updateCurrentUserPassword,
  uploadCurrentUserAvatar,
  type UserProfile,
} from '@/features/user/services/user.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { PasswordFields, ProfileWrapper } from './style';

const ProfilePage: React.FC = () => {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const { user, setUserInfo, logout } = useAuth();
  const nicknameId = useId();
  const currentPasswordId = useId();
  const newPasswordId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [nickname, setNickname] = useState('');
  const [passwordModalVisible, setPasswordModalVisible] = useState(false);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const displayName = useMemo(() => {
    if (profile?.nickname) return profile.nickname;
    if (profile?.username) return profile.username;
    return user?.nickname || user?.username || 'U';
  }, [profile, user]);

  const syncAuthUser = (nextProfile: UserProfile) => {
    const merged = {
      ...(user || {}),
      id: nextProfile.id,
      username: nextProfile.username,
      nickname: nextProfile.nickname || nextProfile.username,
      avatar: nextProfile.avatar || undefined,
      ext: nextProfile.ext || undefined,
    };
    setUserInfo(merged);
  };

  const loadProfile = async () => {
    setLoading(true);
    try {
      const data = await fetchCurrentUserProfile();
      setProfile(data);
      setNickname(data.nickname || data.username || '');
      syncAuthUser(data);
    } catch (error) {
      runtimeLogger.error('Failed to load user profile:', error);
      Toast.error(t('account.profile.readFailed'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPickAvatar = () => {
    if (uploadingAvatar) return;
    fileInputRef.current?.click();
  };

  const onAvatarSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;

    setUploadingAvatar(true);
    try {
      const nextProfile = await uploadCurrentUserAvatar(file);
      setProfile(nextProfile);
      setNickname(nextProfile.nickname || nextProfile.username || '');
      syncAuthUser(nextProfile);
      Toast.success(t('account.profile.avatarUpdated'));
    } catch (error: any) {
      runtimeLogger.error('Failed to upload avatar:', error);
      Toast.error((locale === 'zh-CN' && error?.message) || t('account.profile.avatarFailed'));
    } finally {
      setUploadingAvatar(false);
    }
  };

  const onSaveNickname = async () => {
    const nextNickname = nickname.trim();
    if (!nextNickname) {
      Toast.warning(t('account.profile.nicknameRequired'));
      return;
    }
    setSavingProfile(true);
    try {
      const nextProfile = await updateCurrentUserProfile({ nickname: nextNickname });
      setProfile(nextProfile);
      setNickname(nextProfile.nickname || nextProfile.username || nextNickname);
      syncAuthUser(nextProfile);
      Toast.success(t('account.profile.nicknameSaved'));
    } catch (error: any) {
      runtimeLogger.error('Failed to save nickname:', error);
      Toast.error((locale === 'zh-CN' && error?.message) || t('account.profile.nicknameFailed'));
    } finally {
      setSavingProfile(false);
    }
  };

  const onChangePassword = async () => {
    if (!oldPassword) {
      Toast.warning(t('account.profile.oldPasswordRequired'));
      return;
    }
    if (!newPassword) {
      Toast.warning(t('account.profile.newPasswordRequired'));
      return;
    }
    setSavingPassword(true);
    try {
      await updateCurrentUserPassword({
        oldPassword,
        newPassword,
      });
      setOldPassword('');
      setNewPassword('');
      setPasswordModalVisible(false);
      Toast.success(t('account.profile.passwordSaved'));
    } catch (error: any) {
      runtimeLogger.error('Failed to change password:', error);
      Toast.error((locale === 'zh-CN' && error?.message) || t('account.profile.passwordFailed'));
    } finally {
      setSavingPassword(false);
    }
  };

  const onLogout = () => {
    void (async () => {
      if (await logout()) navigate('/login');
    })();
  };

  const passwordModalHost = useWorkspaceModalHost(passwordModalVisible, () => {
    if (savingPassword) return;
    setPasswordModalVisible(false);
    setOldPassword('');
    setNewPassword('');
  }, !savingPassword);
  const avatarHelp = t(uploadingAvatar ? 'account.profile.avatarBusy' : 'account.profile.avatarHelp');

  return (
    <ProfileWrapper>
      <div className="profile-content">
        <header className="profile-identity">
          <button
            type="button"
            className="avatar-trigger"
            onClick={onPickAvatar}
            disabled={uploadingAvatar}
            title={avatarHelp}
            aria-label={avatarHelp}
          >
            <Avatar
              size="large"
              src={profile?.avatar || user?.avatar}
              style={{ backgroundColor: 'var(--app-accent)', color: 'var(--app-accent-foreground)' }}
            >
              {displayName[0]?.toUpperCase() || 'U'}
            </Avatar>
            <span className="avatar-edit"><OutlineIcon name="pencil" variant="rounded" inheritColor /></span>
          </button>
          <input ref={fileInputRef} type="file" accept="image/*" onChange={onAvatarSelected} hidden />
          <div className="identity-copy">
            <h2>{displayName}</h2>
            {profile?.email && <div title={t('account.profile.emailReadOnly')}>{profile.email}</div>}
            {uploadingAvatar && <div role="status">{avatarHelp}</div>}
          </div>
        </header>

        <div className="profile-row">
          <label htmlFor={nicknameId}>{t('account.profile.nickname')}</label>
          <div className="nickname-controls">
            <Input
              id={nicknameId}
              className="profile-input"
              value={nickname}
              placeholder={t('account.profile.nicknamePlaceholder')}
              onChange={setNickname}
              disabled={loading}
            />
            <Button
              theme="solid"
              className="profile-action-btn save"
              loading={savingProfile}
              onClick={onSaveNickname}
            >
              {t('account.profile.saveNickname')}
            </Button>
          </div>
        </div>

        <div className="profile-row">
          <span>{t('account.profile.password')}</span>
          <ThemeButton
            className="profile-action-btn"
            $variant="outline"
            onClick={() => setPasswordModalVisible(true)}
          >
            {t('account.profile.changePassword')}
          </ThemeButton>
        </div>

        <div className="profile-row sign-out">
          <ThemeButton className="profile-action-btn" $variant="quiet" onClick={onLogout}>
            {t('account.profile.signOut')}
          </ThemeButton>
        </div>
      </div>

      <CompactModal
        {...passwordModalHost}
        className="profile-password-modal"
        centered
        title={t('account.profile.changePassword')}
        visible={passwordModalVisible}
        okText={t('account.profile.confirmPasswordChange')}
        cancelText={t('account.profile.cancel')}
        confirmLoading={savingPassword}
        onOk={onChangePassword}
      >
        <PasswordFields>
          <label htmlFor={currentPasswordId}>{t('account.profile.oldPassword')}</label>
          <Input
            id={currentPasswordId}
            mode="password"
            autoComplete="current-password"
            placeholder={t('account.profile.oldPasswordPlaceholder')}
            value={oldPassword}
            onChange={setOldPassword}
          />
          <label htmlFor={newPasswordId}>{t('account.profile.newPassword')}</label>
          <Input
            id={newPasswordId}
            mode="password"
            autoComplete="new-password"
            placeholder={t('account.profile.newPasswordPlaceholder')}
            value={newPassword}
            onChange={setNewPassword}
          />
        </PasswordFields>
      </CompactModal>
    </ProfileWrapper>
  );
};

export default ProfilePage;
