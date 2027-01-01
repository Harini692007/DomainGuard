import { useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, Code2 } from 'lucide-react';
import { api } from '../lib/api';
import type {
  CompanyProfile,
  DeveloperProfile,
  PortalRole,
  ThemeMode,
} from '../types/domainguard';
import {
  BrandLogo,
  FieldLabel,
  GlassCard,
  INPUT_CLASS,
  PrimaryButton,
  SecondaryButton,
  StatusMessage,
  ThemeToggleButton,
} from './DesignPrimitives';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const INDUSTRIES = [
  'Digital Agency',
  'Financial Technology',
  'Product Engineering',
  'E-Commerce & Retail',
  'Healthcare & Biotech',
  'Cloud Infrastructure',
  'SaaS & Developer Tools',
  'Education & Media',
  'Other',
];
const COMPANY_SIZES = ['1–10', '11–50', '51–200', '201–500', '501–1000', '1000+'];

function isValidUrlInput(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

interface RoleProfileFormProps {
  role: PortalRole;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
  initialDeveloper?: DeveloperProfile | null;
  initialCompany?: CompanyProfile | null;
  embedded?: boolean;
  onBack?: () => void;
  onSaved: (
    saved:
      | { role: 'developer'; profile: DeveloperProfile }
      | { role: 'company'; profile: CompanyProfile },
    message: string,
  ) => void;
}

export function RoleProfileForm({
  role,
  theme,
  onToggleTheme,
  initialDeveloper,
  initialCompany,
  embedded = false,
  onBack,
  onSaved,
}: RoleProfileFormProps) {
  // Developer fields
  const [dName, setDName] = useState(initialDeveloper?.fullName || '');
  const [dEmail, setDEmail] = useState(initialDeveloper?.email || '');
  const [dPhone, setDPhone] = useState(initialDeveloper?.phone || '');
  const [dSkills, setDSkills] = useState(initialDeveloper?.skills || '');
  const [dExperience, setDExperience] = useState(initialDeveloper?.experience || '');
  const [dPortfolio, setDPortfolio] = useState(initialDeveloper?.portfolioUrl || '');

  // Company fields
  const [cName, setCName] = useState(initialCompany?.companyName || '');
  const [cEmail, setCEmail] = useState(initialCompany?.companyEmail || '');
  const [cWebsite, setCWebsite] = useState(initialCompany?.website || '');
  const [cIndustry, setCIndustry] = useState(initialCompany?.industry || 'Digital Agency');
  const [cSize, setCSize] = useState(initialCompany?.companySize || '11–50');
  const [cLocation, setCLocation] = useState(initialCompany?.location || '');
  const [cDescription, setCDescription] = useState(initialCompany?.description || '');
  const [cContact, setCContact] = useState(initialCompany?.contactName || '');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (role === 'developer') {
      if (dName.trim().length < 2) {
        setError('Please enter your full name.');
        return;
      }
      if (!EMAIL_RE.test(dEmail.trim())) {
        setError('Please enter a valid email address.');
        return;
      }
      if (dPhone.trim().length < 6) {
        setError('Please enter a valid phone number.');
        return;
      }
      if (dSkills.trim().length < 2) {
        setError('Please list your skills (for example, React, Python, FastAPI).');
        return;
      }
      if (dExperience.trim().length < 2) {
        setError('Please enter your experience summary.');
        return;
      }
      if (dPortfolio.trim() && !isValidUrlInput(dPortfolio)) {
        setError('Enter a valid portfolio or GitHub URL (for example, https://github.com/username).');
        return;
      }

      setSubmitting(true);
      try {
        const payload = {
          fullName: dName.trim(),
          email: dEmail.trim(),
          phone: dPhone.trim(),
          skills: dSkills.trim(),
          experience: dExperience.trim(),
          portfolioUrl: dPortfolio.trim(),
        };
        const res = initialDeveloper
          ? await api.updateDeveloperProfile(initialDeveloper.id, payload)
          : await api.saveDeveloperProfile(payload);
        const msg = initialDeveloper
          ? 'Developer profile changes saved.'
          : 'Developer profile created and published to the directory.';
        setSuccess(msg);
        onSaved({ role: 'developer', profile: res.profile }, msg);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Company validation
    if (cName.trim().length < 2) {
      setError('Please enter your company name.');
      return;
    }
    if (!EMAIL_RE.test(cEmail.trim())) {
      setError('Please enter a valid company email address.');
      return;
    }
    if (!isValidUrlInput(cWebsite)) {
      setError('Please enter a valid company website URL (for example, https://company.com).');
      return;
    }
    if (!cIndustry.trim()) {
      setError('Please choose an industry.');
      return;
    }
    if (!cSize.trim()) {
      setError('Please select your company size.');
      return;
    }
    if (cLocation.trim().length < 2) {
      setError('Please enter your company location.');
      return;
    }
    if (cDescription.trim().length < 10) {
      setError('Please write a short description (at least 10 characters).');
      return;
    }
    if (cContact.trim().length < 2) {
      setError("Please enter the contact person's name.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        companyName: cName.trim(),
        companyEmail: cEmail.trim(),
        website: cWebsite.trim(),
        industry: cIndustry.trim(),
        companySize: cSize.trim(),
        location: cLocation.trim(),
        description: cDescription.trim(),
        contactName: cContact.trim(),
      };
      const res = initialCompany
        ? await api.updateCompanyProfile(initialCompany.id, payload)
        : await api.saveCompanyProfile(payload);
      const msg = initialCompany
        ? 'Company profile updated and saved.'
        : 'Company profile created and published to the directory.';
      setSuccess(msg);
      onSaved({ role: 'company', profile: res.profile }, msg);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const RoleIcon = role === 'developer' ? Code2 : Building2;
  const isEditing = Boolean(
    (role === 'developer' && initialDeveloper) || (role === 'company' && initialCompany),
  );

  const formContent = (
    <GlassCard className={embedded ? 'w-full' : 'mx-auto w-full max-w-[720px]'}>
      <div className="mb-7 flex items-start gap-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-soft text-brand-blue">
          <RoleIcon className="h-6 w-6" strokeWidth={1.9} />
        </div>
        <div>
          <p className="text-[14px] font-semibold text-brand-blue">
            {role === 'developer' ? 'Developer Profile' : 'Company Profile'}
          </p>
          <h2 className="mt-0.5 text-[26px] font-bold tracking-[-0.025em] text-ink">
            {isEditing ? 'Update your ' : 'Complete your '}
            <span className="font-editorial text-[1.15em] font-semibold italic text-brand-green">
              {role}
            </span>{' '}
            details
          </h2>
        </div>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        {role === 'developer' ? (
          <>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="dev-name" required>
                  Full name
                </FieldLabel>
                <input
                  id="dev-name"
                  type="text"
                  value={dName}
                  onChange={(e) => setDName(e.target.value)}
                  placeholder="Arjun Narayanan"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <FieldLabel htmlFor="dev-email" required>
                  Email ID
                </FieldLabel>
                <input
                  id="dev-email"
                  type="email"
                  value={dEmail}
                  onChange={(e) => setDEmail(e.target.value)}
                  placeholder="arjun@devstudio.io"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="dev-phone" required>
                  Phone number
                </FieldLabel>
                <input
                  id="dev-phone"
                  type="tel"
                  value={dPhone}
                  onChange={(e) => setDPhone(e.target.value)}
                  placeholder="+91 98401 12345"
                  className={`font-mono-tabular ${INPUT_CLASS}`}
                />
              </div>
              <div>
                <FieldLabel htmlFor="dev-portfolio">
                  Portfolio or GitHub link
                </FieldLabel>
                <input
                  id="dev-portfolio"
                  type="url"
                  value={dPortfolio}
                  onChange={(e) => setDPortfolio(e.target.value)}
                  placeholder="https://github.com/username"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="dev-skills" required>
                Skills
              </FieldLabel>
              <input
                id="dev-skills"
                type="text"
                value={dSkills}
                onChange={(e) => setDSkills(e.target.value)}
                placeholder="React, TypeScript, Python, FastAPI, MySQL"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <FieldLabel htmlFor="dev-exp" required>
                Experience
              </FieldLabel>
              <textarea
                id="dev-exp"
                rows={3}
                value={dExperience}
                onChange={(e) => setDExperience(e.target.value)}
                placeholder="4 years building full-stack web applications and cloud monitoring tools"
                className={INPUT_CLASS}
              />
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="cmp-name" required>
                  Company name
                </FieldLabel>
                <input
                  id="cmp-name"
                  type="text"
                  value={cName}
                  onChange={(e) => setCName(e.target.value)}
                  placeholder="Nova Digital Systems"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <FieldLabel htmlFor="cmp-email" required>
                  Company email ID
                </FieldLabel>
                <input
                  id="cmp-email"
                  type="email"
                  value={cEmail}
                  onChange={(e) => setCEmail(e.target.value)}
                  placeholder="contact@novadigital.io"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="cmp-website" required>
                  Website
                </FieldLabel>
                <input
                  id="cmp-website"
                  type="url"
                  value={cWebsite}
                  onChange={(e) => setCWebsite(e.target.value)}
                  placeholder="https://novadigital.io"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <FieldLabel htmlFor="cmp-contact" required>
                  Contact person&apos;s name
                </FieldLabel>
                <input
                  id="cmp-contact"
                  type="text"
                  value={cContact}
                  onChange={(e) => setCContact(e.target.value)}
                  placeholder="Kavya Rajesh"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
              <div>
                <FieldLabel htmlFor="cmp-industry" required>
                  Industry
                </FieldLabel>
                <select
                  id="cmp-industry"
                  value={cIndustry}
                  onChange={(e) => setCIndustry(e.target.value)}
                  className={INPUT_CLASS}
                >
                  {INDUSTRIES.map((ind) => (
                    <option key={ind} value={ind}>
                      {ind}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <FieldLabel htmlFor="cmp-size" required>
                  Company size
                </FieldLabel>
                <select
                  id="cmp-size"
                  value={cSize}
                  onChange={(e) => setCSize(e.target.value)}
                  className={INPUT_CLASS}
                >
                  {COMPANY_SIZES.map((sz) => (
                    <option key={sz} value={sz}>
                      {sz} employees
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <FieldLabel htmlFor="cmp-location" required>
                  Location
                </FieldLabel>
                <input
                  id="cmp-location"
                  type="text"
                  value={cLocation}
                  onChange={(e) => setCLocation(e.target.value)}
                  placeholder="Chennai, India"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="cmp-desc" required>
                Description
              </FieldLabel>
              <textarea
                id="cmp-desc"
                rows={3}
                value={cDescription}
                onChange={(e) => setCDescription(e.target.value)}
                placeholder="Describe your organization, services, and engineering focus."
                className={INPUT_CLASS}
              />
            </div>
          </>
        )}

        {error && <StatusMessage type="error">{error}</StatusMessage>}
        {success && <StatusMessage type="success">{success}</StatusMessage>}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          {onBack && !embedded ? (
            <SecondaryButton onClick={onBack}>
              <ArrowLeft className="h-4 w-4" />
              Change role
            </SecondaryButton>
          ) : (
            <span className="text-[15px] text-ink-muted">
              Fields marked * are required
            </span>
          )}

          <PrimaryButton type="submit" disabled={submitting}>
            {submitting
              ? 'Saving...'
              : isEditing
                ? 'Save changes'
                : 'Save & open dashboard'}
            <ArrowRight className="h-4 w-4" />
          </PrimaryButton>
        </div>
      </form>
    </GlassCard>
  );

  if (embedded) return formContent;

  return (
    <div className="relative z-10 flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-sand-deep bg-surface/95 backdrop-blur-md">
        <div className="mx-auto flex h-[74px] max-w-[1360px] items-center justify-between gap-6 px-5 md:px-10">
          <BrandLogo />
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex cursor-pointer items-center gap-1.5 text-[16px] font-medium text-ink-muted transition-colors hover:text-brand-blue"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to roles
            </button>
          )}
          {theme && onToggleTheme ? (
            <ThemeToggleButton theme={theme} onToggle={onToggleTheme} />
          ) : (
            <div />
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1260px] flex-1 items-center justify-center px-5 py-12 md:px-10 animate-panel-enter">
        {formContent}
      </main>
    </div>
  );
}
