import React, { useState, useEffect, useRef, useCallback } from 'react';
import { AlertCircle, RefreshCw, Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Profile, ScoringRules, Job } from '../../types/job';
import { ScoringRulesEditor } from './ScoringRulesEditor';
import { ProfileDocuments } from './ProfileDocuments';
import { ProfileGeneralInfo } from './ProfileGeneralInfo';
import { ProfileTargetPreferences } from './ProfileTargetPreferences';
import { ProfileQualifications } from './ProfileQualifications';
import { parsePhone } from './profileConstants';
import { ProfileMatchingTerms } from './ProfileMatchingTerms';
import { DEFAULT_PROFILE } from '../../lib/defaultProfile';
import { createProfileAutosave, type ProfileAutosave } from '../../lib/profileAutosave';
import { withMatchingTerms } from '../../lib/profileMatchingTerms';
import { Card, PageHeader } from '@jae-labs/ui';

interface ProfileViewProps {
  profile: Profile | null;
  isLoading?: boolean;
  loadError?: string | null;
  userId?: string | null;
  onSaveProfile: (profile: Profile) => Promise<{ success: boolean; error?: string }>;
  jobs?: Job[];
  profileAutosave?: ProfileAutosave;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  isLoading = false,
  loadError = null,
  userId,
  onSaveProfile,
  profileAutosave,
  jobs,
}) => {
  const { t } = useTranslation();
  const [autosave] = useState(() => profileAutosave ?? createProfileAutosave());
  const [formData, setFormData] = useState(() => autosave.getDraft() ?? profile ?? DEFAULT_PROFILE);

  // Phone separate state
  const initialPhone = parsePhone(formData.phone);
  const [phoneDial, setPhoneDial] = useState<string>(initialPhone.dial || '+353');
  const [phoneNumber, setPhoneNumber] = useState<string>(initialPhone.number);

  // Auto-save state
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestDataRef = useRef<Profile>(formData);
  const queueSaveRef = useRef<(snapshot: Profile) => Promise<void>>(async () => undefined);

  // Synchronize incoming profile changes from other devices or backend
  useEffect(() => {
    if (!profile) return;

    // Remote refreshes must not overwrite edits from this or a previous route mount.
    if (autosave.getDraft()) return;

    // Only update if incoming data is actually different from current local data
    const incomingStr = JSON.stringify(profile);
    const currentStr = JSON.stringify(latestDataRef.current);

    if (incomingStr !== currentStr) {
      setFormData(profile);
      latestDataRef.current = profile;
      const parsed = parsePhone(profile.phone);
      setPhoneDial(parsed.dial || '+353');
      setPhoneNumber(parsed.number);
    }
  }, [profile, autosave]);

  const performSave = useCallback(
    async (dataToSave: Profile) => {
      setSaveStatus('saving');
      setErrorMessage(null);

      let result: { success: boolean };
      try {
        result = await onSaveProfile(dataToSave);
      } catch {
        setSaveStatus('error');
        setErrorMessage(t('profile.autoSaveError'));
        return false;
      }

      if (result.success) {
        setSaveStatus('saved');
        setTimeout(() => {
          setSaveStatus((current) => (current === 'saved' ? 'idle' : current));
        }, 3000);
      } else {
        setSaveStatus('error');
        setErrorMessage(t('profile.autoSaveError'));
      }
      return result.success;
    },
    [onSaveProfile, t]
  );

  const queueSave = useCallback((snapshot: Profile) =>
    autosave.enqueue(snapshot, performSave), [autosave, performSave]);

  useEffect(() => {
    queueSaveRef.current = queueSave;
  }, [queueSave]);

  const updateFormData = useCallback(
    (update: (previous: Profile) => Profile, delay = 800) => {
      const updatedData = update(latestDataRef.current);
      latestDataRef.current = updatedData;
      autosave.stage(updatedData);
      setFormData(updatedData);
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      setSaveStatus('saving');
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        void queueSave(latestDataRef.current);
      }, delay);
    },
    [autosave, queueSave]
  );

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
        void queueSaveRef.current(latestDataRef.current);
      }
    };
  }, []);

  const handleChange = useCallback(
    (field: keyof Profile, value: string | number | string[]) => {
      updateFormData((prev) => ({ ...prev, [field]: value }));
    },
    [updateFormData]
  );

  const handlePhoneChange = useCallback(
    (newDial: string, newNumber: string) => {
      setPhoneDial(newDial);
      setPhoneNumber(newNumber);
      const trimmed = newNumber.trim();
      const combined = newDial ? (trimmed ? `${newDial} ${trimmed}` : newDial) : trimmed;
      handleChange('phone', combined);
    },
    [handleChange]
  );

  // Multiple work modes handler
  const currentWorkModes = formData.work_mode
    ? formData.work_mode.split(',').map((s) => s.trim()).filter(Boolean)
    : [];

  const handleToggleWorkMode = (mode: string) => {
    let nextModes: string[];
    if (currentWorkModes.includes(mode)) {
      nextModes = currentWorkModes.filter((m) => m !== mode);
    } else {
      nextModes = [...currentWorkModes, mode];
    }
    handleChange('work_mode', nextModes.join(', '));
  };

  const currentCertifications = formData.certifications
    ? formData.certifications.split(',').map((s) => s.trim()).filter(Boolean)
    : [];

  const handleScoringRulesChange = (rules: ScoringRules) => {
    updateFormData((prev) => ({ ...prev, scoring_rules: rules }), 500);
  };

  const handleMatchingTermsChange = (terms: string[]) => {
    updateFormData((prev) => withMatchingTerms(prev, terms));
  };

  if (isLoading || loadError || !profile) {
    return (
      <Card className="mx-auto max-w-xl p-6 text-center">
        {isLoading ? (
          <RefreshCw className="mx-auto size-5 animate-spin text-ds-text-muted" aria-label={t('common.loading')} />
        ) : (
          <>
            <AlertCircle className="mx-auto size-5 text-ds-negative" />
            <p role="alert" className="mt-3 text-sm text-ds-negative">{loadError || t('profile.loadError')}</p>
          </>
        )}
      </Card>
    );
  }

  return (
    <div className="space-y-6 pb-16 max-w-5xl mx-auto">
      <Card className="p-5 lg:p-6">
        <PageHeader
          title={t('profile.title')}
          actions={(
            <>
          {saveStatus === 'saving' && (
            <span className="inline-flex items-center gap-1.5 text-xs text-ds-text-secondary">
              <RefreshCw className="size-3 animate-spin text-ds-accent" />
              <span>{t('common.saving')}</span>
            </span>
          )}

          {saveStatus === 'saved' && (
            <span className="inline-flex items-center gap-1.5 text-xs text-ds-positive font-medium">
              <Check className="size-3 text-ds-positive" />
              <span>{t('common.saved')}</span>
            </span>
          )}

          {saveStatus === 'error' && (
            <span className="inline-flex items-center gap-1.5 text-xs text-ds-negative font-medium">
              <AlertCircle className="size-3 text-ds-negative" />
              <span>{t('profile.autoSaveFailed')}</span>
            </span>
          )}
            </>
          )}
        />
      </Card>

      {saveStatus === 'error' && (
        <div className="rounded-ds-card border border-ds-negative/30 bg-ds-negative/10 p-4 text-xs text-ds-negative flex items-start gap-3">
          <AlertCircle className="size-4 text-ds-negative shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-ds-negative">{t('profile.autoSaveNotice')}</p>
            <p className="mt-0.5 text-ds-text-muted">{errorMessage}</p>
          </div>
        </div>
      )}

      <ProfileDocuments userId={userId} />

      <form onSubmit={(e) => e.preventDefault()} className="space-y-6">
        <ProfileGeneralInfo
          formData={formData}
          phoneDial={phoneDial}
          phoneNumber={phoneNumber}
          onPhoneChange={handlePhoneChange}
          onChange={handleChange}
          userId={userId}
        />

        <ProfileTargetPreferences
          formData={formData}
          currentWorkModes={currentWorkModes}
          onChange={handleChange}
          onToggleWorkMode={handleToggleWorkMode}
        />

        <ProfileQualifications
          formData={formData}
          currentCertifications={currentCertifications}
          onChange={handleChange}
          onScoringRulesChange={handleScoringRulesChange}
        />

        <ProfileMatchingTerms profile={formData} onChange={handleMatchingTermsChange} />

        <ScoringRulesEditor
          value={formData.scoring_rules}
          onChange={handleScoringRulesChange}
          jobs={jobs}
          userId={userId}
        />
      </form>


    </div>
  );
};
