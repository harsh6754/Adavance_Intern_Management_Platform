'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { ArrowLeft, ArrowRight, Building2, Check, Clock3, FileCheck2, PenLine, ShieldCheck } from 'lucide-react';

const steps = [
  'Basic Details',
  'Company Details',
  'Documentation',
  'Acknowledgement',
  'Digital Signature',
  'Preview',
  'Save & Submit',
];

const requiredDocuments = [
  { key: 'businessRegistrationCertificate', label: 'Business Registration Certificate' },
  { key: 'gstCertificate', label: 'GST Certificate' },
  { key: 'panCard', label: 'PAN Card' },
  { key: 'bankAccountProof', label: 'Bank Account Proof' },
  { key: 'authorizedSignatoryId', label: 'Authorized Signatory ID' },
];

const initialForm = {
  name: '',
  domain: '',
  companyType: 'Enterprise',
  email: '',
  password: '',
  hrName: '',
  hrEmail: '',
  hrPhone: '',
  adminFirstName: '',
  adminLastName: '',
  legalName: '',
  registrationNumber: '',
  gstNumber: '',
  phone: '',
  address: '',
  city: '',
  state: '',
  country: 'India',
  postalCode: '',
  website: '',
  documents: {
    businessRegistrationCertificate: '',
    gstCertificate: '',
    panCard: '',
    bankAccountProof: '',
    authorizedSignatoryId: '',
    addressProof: '',
    tradeLicense: '',
  },
  acknowledgements: {
    termsAccepted: false,
    dataConfirmed: false,
    onboardingApproved: false,
  },
  signatureName: '',
};

export default function RegisterPage() {
  const [form, setForm] = useState(initialForm);
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState<{ message: string; domain: string } | null>(null);

  const currentStep = step + 1;
  const progress = (currentStep / steps.length) * 100;

  const update = (field: string, value: string) => setForm((f) => ({ ...f, [field]: value }));

  const updateDocument = (documentKey: string, value: string) => {
    setForm((f) => ({
      ...f,
      documents: {
        ...f.documents,
        [documentKey]: value,
      },
    }));
  };

  const handleDocumentFileUpload = (documentKey: string, file: File | null) => {
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === 'string' ? reader.result : '';
      updateDocument(documentKey, value);
    };
    reader.readAsDataURL(file);
  };

  const updateAcknowledgement = (key: keyof typeof initialForm.acknowledgements, value: boolean) => {
    setForm((f) => ({
      ...f,
      acknowledgements: {
        ...f.acknowledgements,
        [key]: value,
      },
    }));
  };

  const validateStep = () => {
    const basicRequired = form.name && form.domain && form.email && form.password && form.adminFirstName && form.adminLastName;
    const companyRequired = form.legalName && form.registrationNumber && form.address && form.city && form.state && form.country;
    const docsRequired = requiredDocuments.every((doc) => !!form.documents[doc.key as keyof typeof form.documents]);

    switch (step) {
      case 0:
        if (!basicRequired) {
          setError('Please complete all required basic details before continuing.');
          return false;
        }
        break;
      case 1:
        if (!companyRequired) {
          setError('Please complete the company information fields before proceeding.');
          return false;
        }
        break;
      case 2:
        if (!docsRequired) {
          setError('Please upload or provide URLs for all required documents before continuing.');
          return false;
        }
        break;
      case 3:
        if (!form.acknowledgements.termsAccepted || !form.acknowledgements.dataConfirmed || !form.acknowledgements.onboardingApproved) {
          setError('Please accept all acknowledgements before moving ahead.');
          return false;
        }
        break;
      case 4:
        if (!form.signatureName.trim()) {
          setError('Please enter the authorized signatory name for the digital signature.');
          return false;
        }
        break;
      default:
        break;
    }

    setError('');
    return true;
  };

  const nextStep = () => {
    if (!validateStep()) return;
    setStep((prev) => Math.min(prev + 1, steps.length - 1));
  };

  const prevStep = () => setStep((prev) => Math.max(prev - 1, 0));

  const handleSubmit = async () => {
    if (!validateStep()) return;

    setError('');
    setLoading(true);

    try {
      await api<{ message: string; requiresApproval: boolean; company: { domain: string; portalUrl?: string } }>('/company/register', {
        method: 'POST',
        body: {
          ...form,
          companyDetails: {
            legalName: form.legalName,
            registrationNumber: form.registrationNumber,
            gstNumber: form.gstNumber,
            phone: form.phone,
            address: form.address,
            city: form.city,
            state: form.state,
            country: form.country,
            postalCode: form.postalCode,
            website: form.website,
          },
          digitalSignature: {
            fullName: form.signatureName,
            signedAt: new Date().toISOString(),
          },
        },
      });

      setSuccess({
        message: 'Your registration request has been submitted for platform admin review.',
        domain: form.domain,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  const renderStepContent = () => {
    switch (step) {
      case 0:
        return (
          <div className="space-y-4 md:grid md:grid-cols-2 md:gap-4">
            <div className="md:col-span-2">
              <label className="mb-1 block text-sm font-medium text-slate-700">Company Name *</label>
              <input className="input-field" value={form.name} onChange={(e) => update('name', e.target.value)} placeholder="Acme Innovations" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Portal Domain *</label>
              <input className="input-field" value={form.domain} onChange={(e) => update('domain', e.target.value)} placeholder="acme" />
              <p className="mt-1 text-xs text-slate-500">portal.com/{form.domain || 'your-domain'}</p>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Company Type</label>
              <select className="input-field" value={form.companyType} onChange={(e) => update('companyType', e.target.value)}>
                <option>Enterprise</option>
                <option>Startup</option>
                <option>University</option>
                <option>Government</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Company Email *</label>
              <input type="email" className="input-field" value={form.email} onChange={(e) => update('email', e.target.value)} placeholder="hello@company.com" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Admin Password *</label>
              <input type="password" className="input-field" value={form.password} onChange={(e) => update('password', e.target.value)} minLength={8} placeholder="Minimum 8 characters" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Admin First Name *</label>
              <input className="input-field" value={form.adminFirstName} onChange={(e) => update('adminFirstName', e.target.value)} placeholder="John" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Admin Last Name *</label>
              <input className="input-field" value={form.adminLastName} onChange={(e) => update('adminLastName', e.target.value)} placeholder="Doe" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">HR Name</label>
              <input className="input-field" value={form.hrName} onChange={(e) => update('hrName', e.target.value)} placeholder="HR Manager" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">HR Email</label>
              <input type="email" className="input-field" value={form.hrEmail} onChange={(e) => update('hrEmail', e.target.value)} placeholder="hr@company.com" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">HR Phone</label>
              <input className="input-field" value={form.hrPhone} onChange={(e) => update('hrPhone', e.target.value)} placeholder="+91 98765 43210" />
            </div>
          </div>
        );
      case 1:
        return (
          <div className="space-y-4 md:grid md:grid-cols-2 md:gap-4">
            <div className="md:col-span-2">
              <label className="mb-1 block text-sm font-medium text-slate-700">Legal Company Name *</label>
              <input className="input-field" value={form.legalName} onChange={(e) => update('legalName', e.target.value)} placeholder="Acme Innovations Private Limited" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Registration Number *</label>
              <input className="input-field" value={form.registrationNumber} onChange={(e) => update('registrationNumber', e.target.value)} placeholder="U74999DL2024PTC123456" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">GST Number</label>
              <input className="input-field" value={form.gstNumber} onChange={(e) => update('gstNumber', e.target.value)} placeholder="27ABCDE1234F1Z5" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Primary Phone</label>
              <input className="input-field" value={form.phone} onChange={(e) => update('phone', e.target.value)} placeholder="+91 99999 99999" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Website</label>
              <input className="input-field" value={form.website} onChange={(e) => update('website', e.target.value)} placeholder="https://example.com" />
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block text-sm font-medium text-slate-700">Registered Address *</label>
              <textarea className="input-field min-h-[110px]" value={form.address} onChange={(e) => update('address', e.target.value)} placeholder="Plot 17, Sector 18, Gurgaon" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">City *</label>
              <input className="input-field" value={form.city} onChange={(e) => update('city', e.target.value)} placeholder="Gurugram" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">State *</label>
              <input className="input-field" value={form.state} onChange={(e) => update('state', e.target.value)} placeholder="Haryana" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Country *</label>
              <input className="input-field" value={form.country} onChange={(e) => update('country', e.target.value)} placeholder="India" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Postal Code</label>
              <input className="input-field" value={form.postalCode} onChange={(e) => update('postalCode', e.target.value)} placeholder="122001" />
            </div>
          </div>
        );
      case 2:
        return (
          <div className="space-y-4">
            {requiredDocuments.map((doc) => (
              <div key={doc.key} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <label className="mb-2 block font-medium text-slate-800">{doc.label} *</label>
                <div className="space-y-3">
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                    className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-600 file:px-3 file:py-2 file:text-sm file:font-medium file:text-white"
                    onChange={(e) => handleDocumentFileUpload(doc.key, e.target.files?.[0] ?? null)}
                  />
                  <input
                    className="input-field"
                    value={form.documents[doc.key as keyof typeof form.documents]}
                    onChange={(e) => updateDocument(doc.key, e.target.value)}
                    placeholder="Or paste document URL / data URL"
                  />
                </div>
              </div>
            ))}

            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-4">
              <p className="font-medium text-slate-800">Optional documents</p>
              <div className="mt-3 space-y-3">
                <input type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-200 file:px-3 file:py-2 file:text-sm file:font-medium file:text-slate-700" onChange={(e) => handleDocumentFileUpload('addressProof', e.target.files?.[0] ?? null)} />
                <input className="input-field" value={form.documents.addressProof} onChange={(e) => updateDocument('addressProof', e.target.value)} placeholder="Address Proof URL / Data URL" />
                <input type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-200 file:px-3 file:py-2 file:text-sm file:font-medium file:text-slate-700" onChange={(e) => handleDocumentFileUpload('tradeLicense', e.target.files?.[0] ?? null)} />
                <input className="input-field" value={form.documents.tradeLicense} onChange={(e) => updateDocument('tradeLicense', e.target.value)} placeholder="Trade License URL / Data URL" />
              </div>
            </div>
          </div>
        );
      case 3:
        return (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p className="font-semibold text-slate-900">Onboarding acknowledgement</p>
              <div className="mt-4 space-y-3 text-sm text-slate-700">
                <label className="flex items-start gap-3">
                  <input type="checkbox" checked={form.acknowledgements.termsAccepted} onChange={(e) => updateAcknowledgement('termsAccepted', e.target.checked)} className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600" />
                  <span>I confirm that I have read and agree to the company onboarding terms and platform usage policy.</span>
                </label>
                <label className="flex items-start gap-3">
                  <input type="checkbox" checked={form.acknowledgements.dataConfirmed} onChange={(e) => updateAcknowledgement('dataConfirmed', e.target.checked)} className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600" />
                  <span>I confirm that the information provided is accurate and all submitted documents are valid and current.</span>
                </label>
                <label className="flex items-start gap-3">
                  <input type="checkbox" checked={form.acknowledgements.onboardingApproved} onChange={(e) => updateAcknowledgement('onboardingApproved', e.target.checked)} className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600" />
                  <span>I authorize the platform to review this onboarding request and approve company access only after verification is complete.</span>
                </label>
              </div>
            </div>
          </div>
        );
      case 4:
        return (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <label className="mb-2 block text-sm font-medium text-slate-700">Authorized Signatory Name *</label>
              <input className="input-field" value={form.signatureName} onChange={(e) => update('signatureName', e.target.value)} placeholder="John Doe" />
              <p className="mt-2 text-xs text-slate-500">This will be recorded as the digital signature for the onboarding approval.</p>
            </div>
          </div>
        );
      case 5:
        return (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-100 text-blue-600">
                  <PenLine className="h-6 w-6" />
                </div>
                <div>
                  <p className="font-semibold text-slate-900">Preview and final review</p>
                  <p className="text-sm text-slate-600">Check every onboarding detail before submitting your company registration.</p>
                </div>
              </div>
              <div className="mt-5 grid gap-3 md:grid-cols-2">
                <div className="rounded-xl bg-white p-3">
                  <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Company</p>
                  <p className="mt-1 font-semibold text-slate-900">{form.name || 'Not provided'}</p>
                  <p className="text-sm text-slate-600">{form.domain || 'domain'}</p>
                </div>
                <div className="rounded-xl bg-white p-3">
                  <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Authorized signatory</p>
                  <p className="mt-1 font-semibold text-slate-900">{form.signatureName || 'Not provided'}</p>
                </div>
                <div className="rounded-xl bg-white p-3 md:col-span-2">
                  <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Address</p>
                  <p className="mt-1 text-sm text-slate-700">{form.address || 'Address not provided'}{form.city ? `, ${form.city}` : ''}{form.state ? `, ${form.state}` : ''}{form.country ? `, ${form.country}` : ''}</p>
                </div>
              </div>
            </div>
          </div>
        );
      case 6:
        return (
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600">
                  <ShieldCheck className="h-6 w-6" />
                </div>
                <div>
                  <p className="font-semibold text-emerald-900">Ready to submit</p>
                  <p className="text-sm text-emerald-700">Your company registration will be sent for platform admin review and approval.</p>
                </div>
              </div>
              <div className="mt-4 rounded-xl bg-white p-4 text-sm text-slate-700">
                <ul className="space-y-2">
                  <li className="flex items-center gap-2"><Check className="h-4 w-4 text-emerald-600" />Basic company profile complete</li>
                  <li className="flex items-center gap-2"><Check className="h-4 w-4 text-emerald-600" />Company details verified</li>
                  <li className="flex items-center gap-2"><Check className="h-4 w-4 text-emerald-600" />Required document checklist submitted</li>
                  <li className="flex items-center gap-2"><Check className="h-4 w-4 text-emerald-600" />Acknowledgements and signature added</li>
                </ul>
              </div>
            </div>
          </div>
        );
      default:
        return null;
    }
  };

  const primaryActionLabel = step === steps.length - 1 ? (loading ? 'Submitting...' : 'Submit Registration') : 'Continue';

  if (success) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(circle_at_top,_#eff6ff,_#f8fafc_55%,_#eef2ff_100%)] px-4 py-8 sm:px-6">
        <div className="card max-w-lg text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
            <Clock3 className="h-7 w-7" />
          </div>
          <h2 className="mb-2 text-2xl font-bold text-slate-900">Registration Submitted</h2>
          <p className="mb-6 text-slate-600">
            {success.message} Once the platform admin approves your request, you will be able to sign in and complete the portal setup.
          </p>
          <Link href="/login" className="btn-primary inline-flex">
            Go to Login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_#eff6ff,_#f8fafc_55%,_#eef2ff_100%)] px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600/10 text-blue-600 shadow-sm">
            <Building2 className="h-7 w-7" />
          </div>
          <h1 className="text-3xl font-bold text-slate-900">Register Your Company</h1>
          <p className="mt-2 text-slate-600">A structured onboarding flow to complete registration and verification.</p>
        </div>

        <div className="card overflow-hidden p-0">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-4">
            <div className="mb-3 flex items-center justify-between text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
              <span>Onboarding Progress</span>
              <span>{currentStep}/{steps.length}</span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full rounded-full bg-blue-600 transition-all duration-300" style={{ width: `${progress}%` }} />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-7">
              {steps.map((item, index) => (
                <div key={item} className="flex items-center gap-2 text-[10px] font-medium">
                  <div className={`flex h-6 w-6 items-center justify-center rounded-full ${index <= step ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-500'}`}>
                    {index < step ? <Check className="h-3.5 w-3.5" /> : index + 1}
                  </div>
                  <span className={index <= step ? 'text-slate-800' : 'text-slate-500'}>{item}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="p-5 md:p-7">
            {error ? <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}

            <div className="mb-5 flex items-center gap-3 rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-800">
              <FileCheck2 className="h-5 w-5" />
              <span><span className="font-semibold">Current step:</span> {steps[step]}</span>
            </div>

            <div className="space-y-6">{renderStepContent()}</div>

            <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
              <button type="button" onClick={prevStep} disabled={step === 0} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 disabled:cursor-not-allowed disabled:opacity-40">
                <ArrowLeft className="h-4 w-4" /> Previous
              </button>

              {step < steps.length - 1 ? (
                <button type="button" onClick={nextStep} className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white">
                  {primaryActionLabel} <ArrowRight className="h-4 w-4" />
                </button>
              ) : (
                <button type="button" onClick={handleSubmit} disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-60">
                  {loading ? 'Submitting...' : 'Save & Submit'}
                </button>
              )}
            </div>
          </div>
        </div>

        <p className="mt-6 text-center text-sm text-slate-600">
          Already registered? <Link href="/login" className="font-medium text-blue-600 hover:underline">Login</Link>
        </p>
      </div>
    </div>
  );
}
