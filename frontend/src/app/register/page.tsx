'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useToast } from '@/components/Toast';
import { formatLongDate } from '@/lib/date-format';
import {
  ArrowLeft, ArrowRight, Building2, Check, ShieldCheck,
  Eye, EyeOff, AlertCircle, CheckCircle2,
  FileText, PenLine, Upload, Clock3,
} from 'lucide-react';

/* ================================================================
   CONSTANTS
================================================================ */
const STEPS = [
  'Basic Details', 'Company Details', 'Documents',
  'Acknowledgement', 'Signature', 'Preview', 'Submit',
];

const REQUIRED_DOCS = [
  { key: 'businessRegistrationCertificate', label: 'Business Registration Certificate' },
  { key: 'gstCertificate',                  label: 'GST Certificate'                   },
  { key: 'panCard',                          label: 'PAN Card'                          },
  { key: 'bankAccountProof',                 label: 'Bank Account Proof'               },
  { key: 'authorizedSignatoryId',            label: 'Authorized Signatory ID'          },
];

const INDUSTRIES = [
  'Information Technology',
  'Finance and Banking',
  'Healthcare',
  'Education',
  'Manufacturing',
  'Retail and E-commerce',
  'Professional Services',
  'Logistics and Transportation',
  'Construction and Real Estate',
  'Government and Public Sector',
  'Other',
];

const EMPLOYEE_RANGES = ['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+'];

/* ================================================================
   TYPES & INITIAL STATE
================================================================ */
const INIT = {
  name: '', domain: '', companyType: 'Enterprise',
  email: '', password: '',
  adminFirstName: '', adminLastName: '',
  hrName: '', hrEmail: '', hrPhone: '',
  legalName: '', registrationNumber: '', gstNumber: '',
  industry: '', employeeCountRange: '', yearFounded: '', businessDescription: '',
  phone: '', address: '', city: '', state: '',
  country: 'India', postalCode: '', website: '',
  documents: {
    businessRegistrationCertificate: '',
    gstCertificate: '', panCard: '',
    bankAccountProof: '', authorizedSignatoryId: '',
    addressProof: '', tradeLicense: '',
  },
  acknowledgements: {
    termsAccepted: false, dataConfirmed: false, onboardingApproved: false,
  },
  signatureName: '',
};
type FormState  = typeof INIT;
type DocKey     = keyof FormState['documents'];
type AckKey     = keyof FormState['acknowledgements'];
type FieldErrors = Partial<Record<string, string>>;
type LocationOption = { id: string; name: string };
type PostalOption = { id: string; code: string };

/* ================================================================
   VALIDATION
================================================================ */
function validateStep(step: number, form: FormState): FieldErrors {
  const errs: FieldErrors = {};
  const req = (k: string, v: string, label: string) => { if (!v.trim()) errs[k] = `${label} is required.`; };
  const emailFmt = (k: string, v: string, label: string) => {
    if (!v.trim()) { errs[k] = `${label} is required.`; return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) errs[k] = `Enter a valid ${label}.`;
  };

  if (step === 0) {
    req('name', form.name, 'Company name');
    if (!form.domain.trim())                           errs.domain = 'Portal domain is required.';
    else if (!/^[a-z0-9-]+$/.test(form.domain))       errs.domain = 'Only lowercase letters, numbers and hyphens.';
    req('companyType', form.companyType, 'Company type');
    emailFmt('email', form.email, 'company email');
    if (!form.password)                                errs.password = 'Password is required.';
    else if (form.password.length < 8)                 errs.password = 'Password must be at least 8 characters.';
    req('adminFirstName', form.adminFirstName, 'First name');
    req('adminLastName',  form.adminLastName,  'Last name');
    if (form.hrEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.hrEmail)) errs.hrEmail = 'Enter a valid HR email.';
  }
  if (step === 1) {
    req('legalName', form.legalName, 'Legal company name');
    req('registrationNumber', form.registrationNumber, 'Registration number');
    req('industry', form.industry, 'Industry');
    req('employeeCountRange', form.employeeCountRange, 'Company size');
    if (!form.yearFounded.trim()) errs.yearFounded = 'Year established is required.';
    else if (!/^\d{4}$/.test(form.yearFounded) || Number(form.yearFounded) < 1800 || Number(form.yearFounded) > new Date().getFullYear()) {
      errs.yearFounded = `Enter a year from 1800 to ${new Date().getFullYear()}.`;
    }
    req('businessDescription', form.businessDescription, 'Business description');
    if (form.businessDescription.trim() && form.businessDescription.trim().length < 30) {
      errs.businessDescription = 'Enter at least 30 characters describing your business.';
    }
    req('phone', form.phone, 'Primary phone');
    if (form.phone.trim() && !/^[+()\d\s.-]{7,25}$/.test(form.phone.trim())) errs.phone = 'Enter a valid contact phone number.';
    req('address', form.address, 'Registered address');
    req('city', form.city, 'City');
    req('state', form.state, 'State');
    req('country', form.country, 'Country');
    if (form.website && !/^https?:\/\/.+/.test(form.website)) errs.website = 'Website must start with http:// or https://';
  }
  if (step === 2) {
    REQUIRED_DOCS.forEach(({ key, label }) => {
      if (!form.documents[key as DocKey]?.trim()) errs[`doc_${key}`] = `${label} is required.`;
    });
  }
  if (step === 3) {
    if (!form.acknowledgements.termsAccepted)     errs.termsAccepted     = 'You must accept the terms.';
    if (!form.acknowledgements.dataConfirmed)     errs.dataConfirmed     = 'You must confirm the data.';
    if (!form.acknowledgements.onboardingApproved) errs.onboardingApproved = 'You must authorise the review.';
  }
  if (step === 4) req('signatureName', form.signatureName, 'Signatory name');
  return errs;
}

/* ================================================================
   PASSWORD STRENGTH
================================================================ */
function pwStrength(pw: string) {
  if (!pw) return { level: 0, label: '', color: '' };
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[A-Z]/.test(pw)) s++;
  if (/[0-9]/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  if (s <= 1) return { level: 1, label: 'Weak',   color: '#ef4444' };
  if (s <= 3) return { level: 2, label: 'Fair',   color: '#f59e0b' };
  if (s === 4) return { level: 3, label: 'Good',  color: '#3b82f6' };
  return              { level: 4, label: 'Strong', color: '#22c55e' };
}

/* ================================================================
   SHARED UI HELPERS
================================================================ */
function FieldWrap({ label, required, error, hint, span2, children }: {
  label: string; required?: boolean; error?: string;
  hint?: string; span2?: boolean; children: React.ReactNode;
}) {
  return (
    <div className={`reg-field${error ? ' reg-field--err' : ''}${span2 ? ' reg-field--span2' : ''}`}>
      <label className="reg-label">
        {label}{required && <span className="reg-required">*</span>}
      </label>
      {children}
      {hint && !error && <p className="reg-hint">{hint}</p>}
      {error && <p className="reg-field-err"><AlertCircle size={11} />{error}</p>}
    </div>
  );
}

/* ================================================================
   MAIN PAGE COMPONENT
================================================================ */
export default function RegisterPage() {
  const { addToast } = useToast();
  const [form, setForm]     = useState<FormState>(INIT);
  const [step, setStep]     = useState(0);
  const [errs, setErrs]     = useState<FieldErrors>({});
  const [loading, setLoading] = useState(false);
  const [showPw, setShowPw]   = useState(false);
  const [success, setSuccess] = useState(false);
  const [countries, setCountries] = useState<LocationOption[]>([]);
  const [states, setStates] = useState<LocationOption[]>([]);
  const [cities, setCities] = useState<LocationOption[]>([]);
  const [postalCodes, setPostalCodes] = useState<PostalOption[]>([]);
  const [countryId, setCountryId] = useState('');
  const [stateId, setStateId] = useState('');
  const [cityId, setCityId] = useState('');
  const panelScrollTimers = useRef(new Map<HTMLElement, ReturnType<typeof setTimeout>>());

  const handlePanelScroll = (event: React.UIEvent<HTMLElement>) => {
    const panel = event.currentTarget;
    panel.classList.add('is-scrolling');
    const activeTimer = panelScrollTimers.current.get(panel);
    if (activeTimer) clearTimeout(activeTimer);

    const timer = setTimeout(() => {
      panel.classList.remove('is-scrolling');
      panelScrollTimers.current.delete(panel);
    }, 700);
    panelScrollTimers.current.set(panel, timer);
  };

  useEffect(() => {
    const root = document.documentElement;
    let documentScrollTimer: ReturnType<typeof setTimeout> | null = null;
    root.classList.add('registration-scroll-ready');

    const handleDocumentScroll = () => {
      root.classList.add('is-scrolling');
      if (documentScrollTimer) clearTimeout(documentScrollTimer);
      documentScrollTimer = setTimeout(() => {
        root.classList.remove('is-scrolling');
        documentScrollTimer = null;
      }, 700);
    };

    window.addEventListener('scroll', handleDocumentScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleDocumentScroll);
      if (documentScrollTimer) clearTimeout(documentScrollTimer);
      root.classList.remove('registration-scroll-ready', 'is-scrolling');
      panelScrollTimers.current.forEach((timer, panel) => {
        clearTimeout(timer);
        panel.classList.remove('is-scrolling');
      });
      panelScrollTimers.current.clear();
    };
  }, []);

  const set = useCallback((k: keyof FormState, v: string) =>
    setForm(f => ({ ...f, [k]: v })), []);

  const setDoc = useCallback((k: DocKey, v: string) =>
    setForm(f => ({ ...f, documents: { ...f.documents, [k]: v } })), []);

  const setAck = useCallback((k: AckKey, v: boolean) =>
    setForm(f => ({ ...f, acknowledgements: { ...f.acknowledgements, [k]: v } })), []);

  const readFile = (k: DocKey, file: File | null) => {
    if (!file) return;
    const r = new FileReader();
    r.onload = () => setDoc(k, typeof r.result === 'string' ? r.result : '');
    r.readAsDataURL(file);
  };

  const goNext = () => {
    const e = validateStep(step, form);
    setErrs(e);
    if (Object.keys(e).length) {
      addToast({ type: 'error', title: 'Please fix the errors before continuing.' });
      return;
    }
    addToast({
      type: 'success',
      title: `Step ${step + 1} complete`,
      message: STEPS[step + 1] ? `Next: ${STEPS[step + 1]}` : undefined,
    });
    setStep(s => s + 1);
    setErrs({});
  };

  const goPrev = () => { setStep(s => Math.max(s - 1, 0)); setErrs({}); };

  const handleSubmit = async () => {
    const e = validateStep(step, form);
    setErrs(e);
    if (Object.keys(e).length) {
      addToast({ type: 'error', title: 'Please fix validation errors.' });
      return;
    }
    setLoading(true);
    try {
      await api('/company/register', {
        method: 'POST',
        body: {
          ...form,
          companyDetails: {
            legalName: form.legalName, registrationNumber: form.registrationNumber,
            industry: form.industry, employeeCountRange: form.employeeCountRange,
            yearFounded: Number(form.yearFounded), businessDescription: form.businessDescription,
            gstNumber: form.gstNumber, phone: form.phone, address: form.address,
            city: form.city, state: form.state, country: form.country,
            postalCode: form.postalCode, website: form.website,
          },
          digitalSignature: { fullName: form.signatureName, signedAt: new Date().toISOString() },
        },
      });
      addToast({ type: 'success', title: 'Registration submitted!', message: 'Awaiting platform admin approval.', duration: 7000 });
      setSuccess(true);
    } catch (err) {
      addToast({ type: 'error', title: 'Registration failed', message: err instanceof Error ? err.message : 'Please try again.' });
    } finally {
      setLoading(false);
    }
  };

  const strength = pwStrength(form.password);
  const progress = ((step + 1) / STEPS.length) * 100;

  const [companyTypes, setCompanyTypes] = useState<string[]>(['Enterprise','Startup','University','Government']);

  // load company types for dropdown
  useEffect(() => {
    api<{ id: string; name: string }[]>('/company/types')
      .then(list => {
        if (Array.isArray(list) && list.length) {
          setCompanyTypes(list.map(t => t.name));
        }
      })
      .catch(() => { /* ignore */ });
  }, []);

  useEffect(() => {
    api<LocationOption[]>('/company/locations/countries')
      .then(list => {
        setCountries(list ?? []);
        const india = (list ?? []).find(country => country.name === form.country);
        if (india) setCountryId(india.id);
      })
      .catch(() => { /* location data is optional until configured */ });
  }, []);

  useEffect(() => {
    setStates([]);
    setCities([]);
    setPostalCodes([]);
    setStateId('');
    setCityId('');
    if (!countryId) return;
    api<LocationOption[]>(`/company/locations/states/${countryId}`)
      .then(setStates)
      .catch(() => setStates([]));
  }, [countryId]);

  useEffect(() => {
    setCities([]);
    setPostalCodes([]);
    setCityId('');
    if (!stateId) return;
    api<LocationOption[]>(`/company/locations/cities/${stateId}`)
      .then(setCities)
      .catch(() => setCities([]));
  }, [stateId]);

  useEffect(() => {
    setPostalCodes([]);
    if (!cityId) return;
    api<PostalOption[]>(`/company/locations/postal-codes/${cityId}`)
      .then(setPostalCodes)
      .catch(() => setPostalCodes([]));
  }, [cityId]);

  /* success screen */
  if (success) {
    return (
      <div className="reg-success-shell">
        <div className="reg-success-card">
          <div className="reg-success-icon"><Clock3 size={26} /></div>
          <h1>Registration Submitted</h1>
          <p>Your request is pending platform admin approval. Once approved you can sign in and complete setup.</p>
          <Link href="/login" className="reg-success-btn">Go to Login <ArrowRight size={15} /></Link>
        </div>
      </div>
    );
  }

  return (
    <div className="reg-shell">
      {/* LEFT PANEL */}
      <aside className="reg-left" onScroll={handlePanelScroll}>
        <div className="reg-brand">
          <Building2 size={18} />
          <span>nexora</span>
        </div>

        <div className="reg-left-body">
          <h2>Company Onboarding</h2>
          <p>Complete each step to register and verify your organisation on the platform.</p>

          <nav className="reg-steps-nav">
            {STEPS.map((label, i) => (
              <div key={label} className={`reg-step-item${i === step ? ' active' : i < step ? ' done' : ''}`}>
                <div className="reg-step-dot">
                  {i < step ? <Check size={10} /> : <span>{i + 1}</span>}
                </div>
                <span className="reg-step-label">{label}</span>
              </div>
            ))}
          </nav>
        </div>

        <div className="reg-left-footer">
          <span className="reg-pill"><ShieldCheck size={11} /> Secure &amp; Encrypted</span>
          <span className="reg-pill"><CheckCircle2 size={11} /> Verified Onboarding</span>
          <Link href="/login" className="reg-sidebar-login">
            <span>Already registered?</span>
            <span>Sign in <ArrowRight size={13} /></span>
          </Link>
        </div>
      </aside>

      {/* RIGHT PANEL */}
      <main className="reg-right" onScroll={handlePanelScroll}>
        <div className="reg-right-inner">
          {/* progress */}
          <div className="reg-progress-track">
            <div className="reg-progress-fill" style={{ width: `${progress}%` }} />
          </div>

          {/* header */}
          <div className="reg-step-header">
            <p className="reg-step-count">Step {step + 1} of {STEPS.length}</p>
            <h1 className="reg-step-title">{STEPS[step]}</h1>
          </div>

          {/* step content */}
          <div className="reg-form-body">
            {step === 0 && <Step0 form={form} set={set} errs={errs} showPw={showPw} setShowPw={setShowPw} strength={strength} companyTypes={companyTypes} />}
            {step === 1 && <Step1 form={form} set={set} errs={errs}
              countries={countries} states={states} cities={cities} postalCodes={postalCodes}
              countryId={countryId} stateId={stateId} cityId={cityId}
              setCountryId={setCountryId} setStateId={setStateId} setCityId={setCityId} />}
            {step === 2 && <Step2 form={form} setDoc={setDoc} readFile={readFile} errs={errs} />}
            {step === 3 && <Step3 form={form} setAck={setAck} errs={errs} />}
            {step === 4 && <Step4 form={form} set={set} errs={errs} />}
            {step === 5 && <Step5 form={form} />}
            {step === 6 && <Step6 />}
          </div>

          {/* nav buttons */}
          <div className="reg-nav">
            <button className="reg-btn-back" onClick={goPrev} disabled={step === 0}>
              <ArrowLeft size={14} /> Back
            </button>
            {step < STEPS.length - 1 ? (
              <button className="reg-btn-next" onClick={goNext}>
                Continue <ArrowRight size={14} />
              </button>
            ) : (
              <button className="reg-btn-submit" onClick={handleSubmit} disabled={loading}>
                {loading
                  ? <><span className="login-spinner" /> Submitting…</>
                  : <>Submit Registration <ArrowRight size={14} /></>}
              </button>
            )}
          </div>

        </div>
      </main>
    </div>
  );
}

/* ================================================================
   STEP 0 — Basic Details
================================================================ */
function Step0({ form, set, errs, showPw, setShowPw, strength, companyTypes }: {
  form: FormState;
  set: (k: keyof FormState, v: string) => void;
  errs: FieldErrors;
  showPw: boolean;
  setShowPw: (v: boolean) => void;
  strength: ReturnType<typeof pwStrength>;
  companyTypes: string[];
}) {
  const slug = (v: string) =>
    v.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');

  return (
    <div className="reg-grid">
      <FieldWrap label="Company Name" required error={errs.name} span2>
        <input className="reg-input" value={form.name} placeholder="Acme Innovations"
          onChange={e => set('name', e.target.value)} />
      </FieldWrap>

      <FieldWrap label="Portal Domain" required error={errs.domain}
        hint={`nexora.io/${form.domain || 'your-domain'}`}>
        <input className="reg-input" value={form.domain} placeholder="acme"
          onChange={e => set('domain', slug(e.target.value))} />
      </FieldWrap>

      <FieldWrap label="Company Type" required error={errs.companyType}>
        <select className="reg-input" value={form.companyType}
          onChange={e => set('companyType', e.target.value)}>
          {companyTypes.map(t => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </FieldWrap>

      <FieldWrap label="Company Email" required error={errs.email}>
        <input className="reg-input" type="email" value={form.email}
          placeholder="hello@company.com" onChange={e => set('email', e.target.value)} />
      </FieldWrap>

      <FieldWrap label="Admin Password" required error={errs.password}>
        <div className="reg-pw-wrap">
          <input className="reg-input" type={showPw ? 'text' : 'password'}
            value={form.password} placeholder="Min. 8 characters"
            onChange={e => set('password', e.target.value)} />
          <button type="button" className="reg-pw-eye" onClick={() => setShowPw(!showPw)}>
            {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>
        {form.password && (
          <div className="reg-strength-row">
            <div className="reg-strength-bar">
              {[1, 2, 3, 4].map(i => (
                <div key={i} className="reg-strength-seg"
                  style={{ background: i <= strength.level ? strength.color : '#e2e8f0' }} />
              ))}
            </div>
            <span className="reg-strength-label" style={{ color: strength.color }}>
              {strength.label}
            </span>
          </div>
        )}
      </FieldWrap>

      <FieldWrap label="Admin First Name" required error={errs.adminFirstName}>
        <input className="reg-input" value={form.adminFirstName} placeholder="John"
          onChange={e => set('adminFirstName', e.target.value)} />
      </FieldWrap>

      <FieldWrap label="Admin Last Name" required error={errs.adminLastName}>
        <input className="reg-input" value={form.adminLastName} placeholder="Doe"
          onChange={e => set('adminLastName', e.target.value)} />
      </FieldWrap>

      <div className="reg-divider-row"><span>HR Contact (optional)</span></div>

      <FieldWrap label="HR Name">
        <input className="reg-input" value={form.hrName} placeholder="HR Manager"
          onChange={e => set('hrName', e.target.value)} />
      </FieldWrap>

      <FieldWrap label="HR Email" error={errs.hrEmail}>
        <input className="reg-input" type="email" value={form.hrEmail}
          placeholder="hr@company.com" onChange={e => set('hrEmail', e.target.value)} />
      </FieldWrap>

      <FieldWrap label="HR Phone">
        <input className="reg-input" value={form.hrPhone} placeholder="+91 98765 43210"
          onChange={e => set('hrPhone', e.target.value)} />
      </FieldWrap>
    </div>
  );
}

/* ================================================================
   STEP 1 — Company Details
================================================================ */
function Step1({ form, set, errs, countries, states, cities, postalCodes,
  countryId, stateId, cityId, setCountryId, setStateId, setCityId }: {
  form: FormState; set: (k: keyof FormState, v: string) => void; errs: FieldErrors;
  countries: LocationOption[]; states: LocationOption[]; cities: LocationOption[]; postalCodes: PostalOption[];
  countryId: string; stateId: string; cityId: string;
  setCountryId: (value: string) => void; setStateId: (value: string) => void; setCityId: (value: string) => void;
}) {
  return (
    <div className="reg-grid">
      <FieldWrap label="Legal Company Name" required error={errs.legalName} span2>
        <input className="reg-input" value={form.legalName}
          placeholder="Acme Innovations Private Limited"
          onChange={e => set('legalName', e.target.value)} />
      </FieldWrap>

      <FieldWrap label="Registration Number" required error={errs.registrationNumber}>
        <input className="reg-input" value={form.registrationNumber}
          placeholder="U74999DL2024PTC123456"
          onChange={e => set('registrationNumber', e.target.value)} />
      </FieldWrap>

      <FieldWrap label="Industry" required error={errs.industry}>
        <select className="reg-input" value={form.industry} onChange={e => set('industry', e.target.value)}>
          <option value="">Select industry</option>
          {INDUSTRIES.map(industry => <option key={industry} value={industry}>{industry}</option>)}
        </select>
      </FieldWrap>

      <FieldWrap label="Company Size" required error={errs.employeeCountRange}
        hint="Choose the current number of employees.">
        <select className="reg-input" value={form.employeeCountRange} onChange={e => set('employeeCountRange', e.target.value)}>
          <option value="">Select employee range</option>
          {EMPLOYEE_RANGES.map(range => <option key={range} value={range}>{range} employees</option>)}
        </select>
      </FieldWrap>

      <FieldWrap label="Year Established" required error={errs.yearFounded}>
        <input className="reg-input" type="number" min="1800" max={new Date().getFullYear()}
          value={form.yearFounded} placeholder="e.g. 2018"
          onChange={e => set('yearFounded', e.target.value)} />
      </FieldWrap>

      <FieldWrap label="Business Description" required error={errs.businessDescription} span2
        hint="Briefly describe your products or services (30-1,500 characters).">
        <textarea className="reg-input reg-textarea" rows={4} maxLength={1500}
          value={form.businessDescription} placeholder="Describe what your company does and the services it provides."
          onChange={e => set('businessDescription', e.target.value)} />
      </FieldWrap>

      <FieldWrap label="GST Number">
        <input className="reg-input" value={form.gstNumber} placeholder="27ABCDE1234F1Z5"
          onChange={e => set('gstNumber', e.target.value)} />
      </FieldWrap>

      <FieldWrap label="Primary Phone" required error={errs.phone}>
        <input className="reg-input" value={form.phone} placeholder="+91 99999 99999"
          onChange={e => set('phone', e.target.value)} />
      </FieldWrap>

      <FieldWrap label="Website" error={errs.website}>
        <input className="reg-input" value={form.website} placeholder="https://example.com"
          onChange={e => set('website', e.target.value)} />
      </FieldWrap>

      <FieldWrap label="Registered Address" required error={errs.address} span2>
        <textarea className="reg-input reg-textarea" value={form.address}
          placeholder="Plot 17, Sector 18, Gurgaon"
          onChange={e => set('address', e.target.value)} />
      </FieldWrap>

      <FieldWrap label="Country" required error={errs.country}>
        <select className="reg-input" value={countryId} onChange={e => {
          const option = countries.find(item => item.id === e.target.value);
          setCountryId(e.target.value);
          set('country', option?.name || '');
          set('state', ''); set('city', ''); set('postalCode', '');
        }}>
          <option value="">Select country</option>
          {countries.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select>
      </FieldWrap>

      <FieldWrap label="State" required error={errs.state}>
        <select className="reg-input" value={stateId} disabled={!countryId} onChange={e => {
          const option = states.find(item => item.id === e.target.value);
          setStateId(e.target.value);
          set('state', option?.name || '');
          set('city', ''); set('postalCode', '');
        }}>
          <option value="">Select state</option>
          {states.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select>
      </FieldWrap>

      <FieldWrap label="City" required error={errs.city}>
        <select className="reg-input" value={cityId} disabled={!stateId} onChange={e => {
          const option = cities.find(item => item.id === e.target.value);
          setCityId(e.target.value);
          set('city', option?.name || '');
          set('postalCode', '');
        }}>
          <option value="">Select city</option>
          {cities.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select>
      </FieldWrap>

      <FieldWrap label="Postal Code">
        <select className="reg-input" value={form.postalCode} disabled={!cityId} onChange={e => set('postalCode', e.target.value)}>
          <option value="">Select postal code</option>
          {postalCodes.map(option => <option key={option.id} value={option.code}>{option.code}</option>)}
        </select>
      </FieldWrap>
    </div>
  );
}

/* ================================================================
   STEP 2 — Documents
================================================================ */
function Step2({ form, setDoc, readFile, errs }: {
  form: FormState;
  setDoc: (k: DocKey, v: string) => void;
  readFile: (k: DocKey, f: File | null) => void;
  errs: FieldErrors;
}) {
  return (
    <div className="reg-docs-list">
      {REQUIRED_DOCS.map(({ key, label }) => (
        <div key={key} className={`reg-doc-card${errs[`doc_${key}`] ? ' reg-doc-card--err' : ''}`}>
          <div className="reg-doc-header">
            <FileText size={15} />
            <span>{label}</span>
            <span className="reg-required">*</span>
            {form.documents[key as DocKey] && <span className="reg-doc-done"><Check size={11} /> Uploaded</span>}
          </div>
          <label className="reg-file-btn">
            <Upload size={13} /> Choose file
            <input type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" className="sr-only"
              onChange={e => readFile(key as DocKey, e.target.files?.[0] ?? null)} />
          </label>
          <input className="reg-input reg-doc-url" value={form.documents[key as DocKey]}
            placeholder="Or paste document URL"
            onChange={e => setDoc(key as DocKey, e.target.value)} />
          {errs[`doc_${key}`] && (
            <p className="reg-field-err"><AlertCircle size={11} />{errs[`doc_${key}`]}</p>
          )}
        </div>
      ))}

      <div className="reg-doc-card reg-doc-card--optional">
        <p className="reg-doc-optional-title">Optional Documents</p>
        {(['addressProof', 'tradeLicense'] as DocKey[]).map(k => (
          <div key={k} className="reg-optional-row">
            <label className="reg-label" style={{ textTransform: 'capitalize' }}>
              {k.replace(/([A-Z])/g, ' $1')}
            </label>
            <label className="reg-file-btn">
              <Upload size={13} /> Choose file
              <input type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" className="sr-only"
                onChange={e => readFile(k, e.target.files?.[0] ?? null)} />
            </label>
            <input className="reg-input reg-doc-url" value={form.documents[k]}
              placeholder="Or paste URL" onChange={e => setDoc(k, e.target.value)} />
          </div>
        ))}
      </div>
    </div>
  );
}

/* ================================================================
   STEP 3 — Acknowledgement
================================================================ */
function Step3({ form, setAck, errs }: {
  form: FormState; setAck: (k: AckKey, v: boolean) => void; errs: FieldErrors;
}) {
  const items: { key: AckKey; text: string }[] = [
    { key: 'termsAccepted',     text: 'I confirm I have read and agree to the company onboarding terms and platform usage policy.' },
    { key: 'dataConfirmed',     text: 'I confirm all information provided is accurate and all submitted documents are valid and current.' },
    { key: 'onboardingApproved', text: 'I authorise the platform to review this onboarding request and approve company access after verification.' },
  ];
  return (
    <div className="reg-ack-list">
      {items.map(({ key, text }) => (
        <label key={key} className={`reg-ack-item${errs[key] ? ' reg-ack-item--err' : ''}`}>
          <span className={`reg-checkbox${form.acknowledgements[key] ? ' checked' : ''}`}
            onClick={() => setAck(key, !form.acknowledgements[key])}>
            {form.acknowledgements[key] && <Check size={11} />}
          </span>
          <input type="checkbox" className="sr-only" checked={form.acknowledgements[key]}
            onChange={e => setAck(key, e.target.checked)} />
          <span className="reg-ack-text">{text}</span>
        </label>
      ))}
      {(errs.termsAccepted || errs.dataConfirmed || errs.onboardingApproved) && (
        <p className="reg-field-err" style={{ marginTop: '0.5rem' }}>
          <AlertCircle size={11} /> Please accept all three acknowledgements.
        </p>
      )}
    </div>
  );
}

/* ================================================================
   STEP 4 — Digital Signature
================================================================ */
function Step4({ form, set, errs }: {
  form: FormState; set: (k: keyof FormState, v: string) => void; errs: FieldErrors;
}) {
  return (
    <div className="reg-sig-wrap">
      <div className="reg-sig-info">
        <PenLine size={18} />
        <div>
          <p className="reg-sig-info-title">Digital Signature</p>
          <p className="reg-sig-info-sub">
            Enter the full name of the authorised signatory. This will be recorded with a timestamp as the official digital signature for this onboarding request.
          </p>
        </div>
      </div>
      <FieldWrap label="Authorised Signatory Full Name" required error={errs.signatureName}>
        <input className="reg-input reg-sig-input" value={form.signatureName}
          placeholder="e.g. John Doe"
          onChange={e => set('signatureName', e.target.value)} />
      </FieldWrap>
      {form.signatureName && (
        <div className="reg-sig-preview">
          <p className="reg-sig-preview-label">Signature preview</p>
          <p className="reg-sig-preview-name">{form.signatureName}</p>
          <p className="reg-sig-preview-date">Signed: {formatLongDate(new Date())}</p>
        </div>
      )}
    </div>
  );
}

/* ================================================================
   STEP 5 — Preview
================================================================ */
function Step5({ form }: { form: FormState }) {
  const rows: [string, string][] = [
    ['Company',         form.name || '—'],
    ['Domain',          form.domain ? `nexora.io/${form.domain}` : '—'],
    ['Type',            form.companyType],
    ['Industry',        form.industry || '—'],
    ['Company Size',    form.employeeCountRange ? `${form.employeeCountRange} employees` : '—'],
    ['Year Established',form.yearFounded || '—'],
    ['Email',           form.email || '—'],
    ['Admin',           `${form.adminFirstName} ${form.adminLastName}`.trim() || '—'],
    ['Legal Name',      form.legalName || '—'],
    ['Reg. Number',     form.registrationNumber || '—'],
    ['Business Profile',form.businessDescription || '—'],
    ['Primary Phone',   form.phone || '—'],
    ['Address',         [form.address, form.city, form.state, form.country].filter(Boolean).join(', ') || '—'],
    ['Signatory',       form.signatureName || '—'],
    ['Docs uploaded',   REQUIRED_DOCS.filter(d => form.documents[d.key as DocKey]).length + ' / ' + REQUIRED_DOCS.length],
  ];
  return (
    <div className="reg-preview">
      <div className="reg-preview-header">
        <ShieldCheck size={18} />
        <div>
          <p className="reg-preview-title">Review your registration</p>
          <p className="reg-preview-sub">Check everything before submitting. Go back to make changes.</p>
        </div>
      </div>
      <div className="reg-preview-grid">
        {rows.map(([k, v]) => (
          <div key={k} className="reg-preview-row">
            <span className="reg-preview-key">{k}</span>
            <span className="reg-preview-val">{v}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ================================================================
   STEP 6 — Submit confirmation
================================================================ */
function Step6() {
  return (
    <div className="reg-submit-screen">
      <div className="reg-submit-icon"><ShieldCheck size={26} /></div>
      <p className="reg-submit-title">Ready to submit</p>
      <p className="reg-submit-sub">
        Your company registration will be sent to the platform admin for review and approval. Click <strong>Submit Registration</strong> below to proceed.
      </p>
      <ul className="reg-submit-checks">
        {[
          'Company profile complete',
          'Company details verified',
          'Required documents submitted',
          'Acknowledgements & signature added',
        ].map(t => (
          <li key={t}><CheckCircle2 size={15} />{t}</li>
        ))}
      </ul>
    </div>
  );
}
