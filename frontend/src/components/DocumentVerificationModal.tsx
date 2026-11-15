'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  X, ZoomIn, ZoomOut, RotateCw, Maximize2, Download,
  ScanLine, CheckCircle2, XCircle, AlertTriangle, Info,
  ShieldCheck, ShieldAlert, ShieldX, RefreshCw,
  FileText, Eye, ChevronLeft, ChevronRight, Loader2,
} from 'lucide-react';

/* ================================================================
   TYPES
================================================================ */
export interface DocToVerify {
  id: string;
  document_name: string;
  document_type: string;
  is_required: boolean;
  status: string;
  latest_file_url: string | null;
  latest_file_name: string | null;
  latest_mime_type: string | null;
}

export interface ScanResult {
  documentId: string;
  expectedType: string;
  expectedDisplayName?: string;
  detectedType: string;
  detectedDisplayName?: string;
  classification: 'MATCH' | 'MISMATCH' | 'REVIEW_REQUIRED' | 'LOW_CONFIDENCE';
  confidence: number;
  ocrConfidence: number;
  structureMatchScore?: number;
  keywordMatchScore?: number;
  imageQualityScore?: number;
  authenticityRisk?: 'LOW' | 'MEDIUM' | 'HIGH';
  status: string;
  verificationProvider?: string;
  modelName?: string;
  authorityVerified?: boolean;
  formatChecks?: Record<string, 'VALID_FORMAT' | 'INVALID_FORMAT' | 'NOT_DETECTED' | 'NOT_APPLICABLE'>;
  message: string;
  suggestedAction?: string;
  detectedIndicators?: string[];
  imageQualityIssues?: string[];
  extractedText?: string;
  fileValidation?: {
    fileValid: boolean;
    mimeType: string;
    pages?: number;
    fileSize?: string;
    resolution?: string;
  };
}

interface Props {
  doc: DocToVerify;
  companyName: string;
  domain: string;
  onClose: () => void;
  onVerify: (docId: string, status: 'VERIFIED' | 'REJECTED' | 'REUPLOAD_REQUESTED', notes?: string) => Promise<void>;
  onScan: (docId: string) => Promise<ScanResult>;
}

/* ================================================================
   HELPERS
================================================================ */
function isPdf(url: string | null, mime: string | null) {
  if (!url) return false;
  if (mime?.includes('pdf')) return true;
  return url.toLowerCase().includes('.pdf') || url.startsWith('data:application/pdf');
}

function isImage(url: string | null, mime: string | null) {
  if (!url) return false;
  if (mime?.startsWith('image/')) return true;
  return /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(url) || url.startsWith('data:image/');
}

function confidenceColor(c: number) {
  if (c >= 0.9)  return '#22c55e';
  if (c >= 0.75) return '#f59e0b';
  return '#ef4444';
}

function confidenceLabel(c: number) {
  if (c >= 0.9)  return 'High Confidence';
  if (c >= 0.75) return 'Review Required';
  return 'Low Confidence';
}

type Theme = { bg: string; border: string; icon: React.ReactNode; color: string; heading: string };

function classificationTheme(cls: ScanResult['classification'], confidence: number): Theme {
  if (cls === 'MATCH' && confidence >= 0.9)
    return { bg: '#f0fdf4', border: '#86efac', icon: <ShieldCheck size={22} />, color: '#15803d', heading: 'Document Matched' };
  if (cls === 'MATCH')
    return { bg: '#fffbeb', border: '#fde68a', icon: <ShieldAlert size={22} />, color: '#b45309', heading: 'Possible Match — Review' };
  if (cls === 'MISMATCH')
    return { bg: '#fff1f2', border: '#fda4af', icon: <ShieldX size={22} />,     color: '#be123c', heading: 'Unexpected Document' };
  if (cls === 'LOW_CONFIDENCE')
    return { bg: '#fffbeb', border: '#fde68a', icon: <ShieldAlert size={22} />, color: '#b45309', heading: 'Low Confidence — Cannot Classify' };
  // REVIEW_REQUIRED
  return   { bg: '#fffbeb', border: '#fde68a', icon: <ShieldAlert size={22} />, color: '#b45309', heading: 'Manual Review Required' };
}

const SCAN_STAGES = [
  { key: 'file',     label: 'File Validation',         icon: <FileText size={13} /> },
  { key: 'ocr',      label: 'OCR Text Extraction',      icon: <ScanLine size={13} /> },
  { key: 'classify', label: 'Document Classification',  icon: <Eye size={13} /> },
  { key: 'compare',  label: 'Expected-type Comparison', icon: <ShieldCheck size={13} /> },
  { key: 'score',    label: 'Confidence Calculation',   icon: <CheckCircle2 size={13} /> },
];

/* ================================================================
   CONFIDENCE BAR
================================================================ */
function ConfBar({ value, color, label }: { value: number; color: string; label: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem' }}>
        <span style={{ color: '#64748b', fontWeight: 500 }}>{label}</span>
        <span style={{ fontWeight: 700, color }}>{Math.round(value * 100)}%</span>
      </div>
      <div style={{ height: 7, background: '#e2e8f0', borderRadius: 9999, overflow: 'hidden' }}>
        <div style={{
          height: '100%', width: `${value * 100}%`,
          background: color, borderRadius: 9999,
          transition: 'width 0.8s ease',
        }} />
      </div>
    </div>
  );
}

/* ================================================================
   SCAN PROGRESS STEPPER
================================================================ */
function ScanProgress({ activeStage }: { activeStage: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
      {SCAN_STAGES.map((s, i) => {
        const done    = i < activeStage;
        const current = i === activeStage;
        return (
          <div key={s.key} style={{
            display: 'flex', alignItems: 'center', gap: '0.65rem',
            padding: '0.5rem 0.75rem', borderRadius: '0.5rem',
            background: current ? '#eff6ff' : done ? '#f0fdf4' : '#f8fafc',
            border: `1px solid ${current ? '#bfdbfe' : done ? '#bbf7d0' : '#e2e8f0'}`,
            transition: 'all 0.25s ease',
          }}>
            <div style={{
              width: 26, height: 26, borderRadius: '50%', flexShrink: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: current ? '#2563eb' : done ? '#22c55e' : '#e2e8f0',
              color: current || done ? '#fff' : '#94a3b8',
            }}>
              {current
                ? <Loader2 size={13} style={{ animation: 'spin 0.7s linear infinite' }} />
                : done ? <CheckCircle2 size={13} /> : s.icon}
            </div>
            <span style={{
              fontSize: '0.8rem', fontWeight: current ? 600 : 500,
              color: current ? '#1d4ed8' : done ? '#15803d' : '#64748b',
            }}>
              {s.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* ================================================================
   MAIN MODAL
================================================================ */
export default function DocumentVerificationModal({ doc, companyName, onClose, onScan, onVerify }: Props) {
  /* viewer state */
  const [zoom, setZoom]         = useState(1);
  const [rotation, setRotation] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [page, setPage]         = useState(1);

  /* scan state */
  const [scanning, setScanning]       = useState(false);
  const [scanStage, setScanStage]     = useState(-1);
  const [result, setResult]           = useState<ScanResult | null>(null);
  const [scanError, setScanError]     = useState('');

  /* action state */
  const [acting, setActing]   = useState(false);
  const [notes, setNotes]     = useState('');
  const [showNotes, setShowNotes] = useState(false);
  const [actionDone, setActionDone] = useState('');

  const viewerRef = useRef<HTMLDivElement>(null);

  /* lock body scroll while open */
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  /* keyboard shortcuts */
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === '+' || e.key === '=') setZoom(z => Math.min(z + 0.25, 3));
      if (e.key === '-') setZoom(z => Math.max(z - 0.25, 0.5));
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  /* run scan with animated stage progression */
  const runScan = useCallback(async () => {
    setScanning(true);
    setScanStage(0);
    setScanError('');
    setResult(null);

    // animate through stages while waiting for API
    const stageTimer = (i: number) => setTimeout(() => setScanStage(i), i * 700);
    const timers = SCAN_STAGES.map((_, i) => stageTimer(i));

    try {
      const res = await onScan(doc.id);
      // wait for animation to finish (last stage)
      await new Promise(r => setTimeout(r, SCAN_STAGES.length * 700 + 200));
      setScanStage(SCAN_STAGES.length); // all done
      setResult(res);
    } catch (e) {
      setScanError(e instanceof Error ? e.message : 'Scan failed. Please try again.');
    } finally {
      timers.forEach(clearTimeout);
      setScanning(false);
    }
  }, [doc.id, onScan]);

  const handleAction = async (status: 'VERIFIED' | 'REJECTED' | 'REUPLOAD_REQUESTED') => {
    setActing(true);
    try {
      await onVerify(doc.id, status, notes || undefined);
      setActionDone(status);
    } catch (e) {
      setScanError(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setActing(false);
    }
  };

  const theme = result ? classificationTheme(result.classification, result.confidence) : null;
  const hasScanResult = !!result && !scanning;
  const url = doc.latest_file_url;

  return (
    <div className="dvm-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className={`dvm-shell${fullscreen ? ' dvm-shell--fs' : ''}`}>

        {/* ── HEADER ─────────────────────────────────── */}
        <div className="dvm-header">
          <div className="dvm-header-left">
            <div className="dvm-header-icon">
              <FileText size={16} />
            </div>
            <div>
              <p className="dvm-header-title">{doc.document_name}</p>
              <p className="dvm-header-sub">{companyName} · KYC Verification</p>
            </div>
          </div>
          <div className="dvm-header-right">
            <button className="dvm-icon-btn" title="Toggle fullscreen" onClick={() => setFullscreen(v => !v)}>
              <Maximize2 size={15} />
            </button>
            {url && (
              <a className="dvm-icon-btn" href={url} download target="_blank" rel="noreferrer" title="Download">
                <Download size={15} />
              </a>
            )}
            <button className="dvm-icon-btn" onClick={onClose} title="Close (Esc)">
              <X size={16} />
            </button>
          </div>
        </div>

        {/* ── BODY ───────────────────────────────────── */}
        <div className="dvm-body">

          {/* LEFT: document viewer */}
          <div className="dvm-viewer-panel" ref={viewerRef}>
            {/* viewer toolbar */}
            <div className="dvm-viewer-toolbar">
              <button className="dvm-icon-btn" title="Zoom out (−)" onClick={() => setZoom(z => Math.max(z - 0.25, 0.5))}>
                <ZoomOut size={14} />
              </button>
              <span className="dvm-zoom-label">{Math.round(zoom * 100)}%</span>
              <button className="dvm-icon-btn" title="Zoom in (+)" onClick={() => setZoom(z => Math.min(z + 0.25, 3))}>
                <ZoomIn size={14} />
              </button>
              <div className="dvm-toolbar-sep" />
              <button className="dvm-icon-btn" title="Rotate" onClick={() => setRotation(r => (r + 90) % 360)}>
                <RotateCw size={14} />
              </button>
              <button className="dvm-icon-btn dvm-icon-btn--ghost" title="Reset"
                onClick={() => { setZoom(1); setRotation(0); }}>
                <RefreshCw size={13} />
              </button>
            </div>

            {/* document display area */}
            <div className="dvm-doc-area">
              {!url ? (
                <div className="dvm-no-doc">
                  <FileText size={40} style={{ color: '#94a3b8', marginBottom: '0.5rem' }} />
                  <p style={{ color: '#64748b', fontWeight: 500, margin: 0 }}>No document uploaded</p>
                  <p style={{ color: '#94a3b8', fontSize: '0.8rem', margin: '0.25rem 0 0' }}>
                    The company has not yet uploaded a file for this document type.
                  </p>
                </div>
              ) : isPdf(url, doc.latest_mime_type) ? (
                <iframe
                  src={`${url}#toolbar=0&navpanes=0&scrollbar=1&page=${page}`}
                  title={doc.document_name}
                  className="dvm-iframe"
                  style={{ transform: `scale(${zoom}) rotate(${rotation}deg)`, transformOrigin: 'top center' }}
                />
              ) : isImage(url, doc.latest_mime_type) ? (
                <div className="dvm-img-wrap">
                  <img
                    src={url}
                    alt={doc.document_name}
                    className="dvm-img"
                    style={{ transform: `scale(${zoom}) rotate(${rotation}deg)` }}
                  />
                </div>
              ) : (
                <div className="dvm-no-doc">
                  <FileText size={36} style={{ color: '#94a3b8' }} />
                  <p style={{ margin: '0.5rem 0 0', color: '#64748b', fontWeight: 500 }}>
                    {doc.latest_file_name || 'Document uploaded'}
                  </p>
                  <a href={url} target="_blank" rel="noreferrer"
                    style={{ marginTop: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                      fontSize: '0.83rem', color: '#2563eb', textDecoration: 'none', fontWeight: 500 }}>
                    Open in new tab →
                  </a>
                </div>
              )}
            </div>

            {/* page nav for PDF */}
            {isPdf(url, doc.latest_mime_type) && (
              <div className="dvm-page-nav">
                <button className="dvm-icon-btn" disabled={page === 1} onClick={() => setPage(p => p - 1)}>
                  <ChevronLeft size={14} />
                </button>
                <span style={{ fontSize: '0.78rem', color: '#64748b' }}>Page {page}</span>
                <button className="dvm-icon-btn" onClick={() => setPage(p => p + 1)}>
                  <ChevronRight size={14} />
                </button>
              </div>
            )}
          </div>

          {/* RIGHT: verification panel */}
          <div className="dvm-right-panel">

            {/* Document info */}
            <div className="dvm-info-block">
              <div className="dvm-info-row">
                <span className="dvm-info-key">Document Type</span>
                <span className="dvm-info-val">{doc.document_type.replace(/_/g, ' ')}</span>
              </div>
              <div className="dvm-info-row">
                <span className="dvm-info-key">Current Status</span>
                <span className={`sa-badge ${
                  doc.status === 'VERIFIED' ? 'verified' :
                  doc.status === 'REJECTED' ? 'rejected' :
                  doc.status === 'SUBMITTED' ? 'submitted' : 'pending'}`}>
                  {doc.status.replace(/_/g, ' ')}
                </span>
              </div>
              <div className="dvm-info-row">
                <span className="dvm-info-key">Required</span>
                <span className="dvm-info-val">{doc.is_required ? 'Yes' : 'Optional'}</span>
              </div>
              {doc.latest_file_name && (
                <div className="dvm-info-row">
                  <span className="dvm-info-key">File</span>
                  <span className="dvm-info-val" style={{ wordBreak: 'break-all', fontSize: '0.75rem' }}>
                    {doc.latest_file_name}
                  </span>
                </div>
              )}
            </div>

            {/* Action done banner */}
            {actionDone && (
              <div className="dvm-action-done">
                <CheckCircle2 size={16} />
                <div>
                  <p style={{ margin: 0, fontWeight: 700, fontSize: '0.88rem' }}>Action saved</p>
                  <p style={{ margin: 0, fontSize: '0.78rem', opacity: 0.8 }}>
                    Document marked as {actionDone.replace(/_/g, ' ').toLowerCase()}.
                  </p>
                </div>
              </div>
            )}

            {scanError && (
              <div className="dvm-error-block">
                <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                <span>{scanError}</span>
              </div>
            )}

            {/* SCAN section */}
            {!hasScanResult ? (
              <div className="dvm-scan-section">
                {scanning ? (
                  <>
                    <p className="dvm-section-title">
                      <ScanLine size={14} /> Scanning document…
                    </p>
                    <ScanProgress activeStage={scanStage} />
                  </>
                ) : (
                  <>
                    <p className="dvm-section-title">
                      <ScanLine size={14} /> AI Document Verification
                    </p>
                    <p className="dvm-section-desc">
                      Gemini analyzes the uploaded file for document type and readability. Scanning sends the document to Google for processing. This is not an official government authenticity or validity check; review the original and verify it independently before approving.
                    </p>
                    <button className="dvm-scan-btn" onClick={runScan} disabled={!url || scanning}>
                      <ScanLine size={15} />
                      Scan &amp; Verify Document
                    </button>
                    {!url && (
                      <p style={{ fontSize: '0.75rem', color: '#94a3b8', textAlign: 'center', margin: 0 }}>
                        No file uploaded — cannot scan.
                      </p>
                    )}
                  </>
                )}
              </div>
            ) : (
              /* ── SCAN RESULT ── */
              <div className="dvm-result-section" style={{ borderColor: theme!.border, background: theme!.bg }}>

                {/* ── classification header ── */}
                <div className="dvm-result-header" style={{ color: theme!.color }}>
                  {theme!.icon}
                  <div>
                    <p className="dvm-result-heading">{theme!.heading}</p>
                    <p className="dvm-result-sub">
                      {confidenceLabel(result!.confidence)} · {Math.round(result!.confidence * 100)}% overall
                    </p>
                  </div>
                </div>

                {/* ── expected vs detected ── */}
                <div className="dvm-match-grid">
                  <div className="dvm-match-cell">
                    <span className="dvm-match-label">Expected</span>
                    <span className="dvm-match-val">
                      {result!.expectedDisplayName ?? result!.expectedType.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="dvm-match-arrow" style={{ color: theme!.color, fontWeight: 700, fontSize: '1.1rem' }}>
                    {result!.classification === 'MATCH' ? '✓' : result!.classification === 'MISMATCH' ? '✕' : '?'}
                  </div>
                  <div className="dvm-match-cell">
                    <span className="dvm-match-label">Detected</span>
                    <span className="dvm-match-val" style={{ color: theme!.color }}>
                      {result!.detectedDisplayName ?? result!.detectedType.replace(/_/g, ' ')}
                    </span>
                  </div>
                </div>

                {/* ── four-signal confidence bars ── */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <p style={{ margin: '0 0 0.25rem', fontSize: '0.7rem', fontWeight: 700,
                    textTransform: 'uppercase', letterSpacing: '0.06em', color: '#94a3b8' }}>
                    Signal Breakdown
                  </p>
                  <ConfBar value={result!.confidence}       color={confidenceColor(result!.confidence)}       label="Overall Confidence" />
                  <ConfBar value={result!.ocrConfidence}    color={confidenceColor(result!.ocrConfidence)}    label="OCR Text Analysis" />
                  {result!.structureMatchScore != null && (
                    <ConfBar value={result!.structureMatchScore} color={confidenceColor(result!.structureMatchScore)} label="Document Structure" />
                  )}
                  {result!.keywordMatchScore != null && (
                    <ConfBar value={result!.keywordMatchScore}   color={confidenceColor(result!.keywordMatchScore)}   label="Keyword Match" />
                  )}
                  {result!.imageQualityScore != null && (
                    <ConfBar value={result!.imageQualityScore}   color={confidenceColor(result!.imageQualityScore)}   label="Image Quality" />
                  )}
                </div>

                {/* ── detected indicators ── */}
                {result!.detectedIndicators && result!.detectedIndicators.length > 0 && (
                  <div className="dvm-indicators">
                    <p className="dvm-indicators-title">
                      <CheckCircle2 size={12} /> Detected Indicators
                    </p>
                    {result!.detectedIndicators.map((ind, i) => (
                      <div key={i} className="dvm-indicator-row">
                        <span className="dvm-indicator-dot" style={{ background: theme!.color }} />
                        {ind}
                      </div>
                    ))}
                  </div>
                )}

                {/* ── image quality issues ── */}
                {result!.imageQualityIssues && result!.imageQualityIssues.length > 0 && (
                  <div className="dvm-quality-issues">
                    <p className="dvm-quality-title">
                      <AlertTriangle size={12} /> Image Quality Issues
                    </p>
                    {result!.imageQualityIssues.map((issue, i) => (
                      <div key={i} className="dvm-quality-row">{issue}</div>
                    ))}
                    <div className="dvm-quality-tips">
                      <p style={{ margin: '0.3rem 0 0.2rem', fontWeight: 600, fontSize: '0.72rem', color: '#92400e' }}>
                        Suggestions:
                      </p>
                      {['Upload a clearer image or original PDF',
                        'Ensure all document edges are visible',
                        'Avoid glare, reflections, and shadows',
                        'Do not crop or rotate the document'].map(tip => (
                        <p key={tip} style={{ margin: '0.1rem 0', fontSize: '0.73rem', color: '#92400e' }}>• {tip}</p>
                      ))}
                    </div>
                  </div>
                )}

                {/* ── file validation ── */}
                {result!.fileValidation && (
                  <div className="dvm-fv-block">
                    <p className="dvm-fv-title"><Info size={12} /> File Validation</p>
                    <div className="dvm-fv-grid">
                      {([
                        ['Valid', result!.fileValidation.fileValid ? '✓ Yes' : '✗ No'],
                        ['MIME', result!.fileValidation.mimeType],
                        result!.fileValidation.pages != null ? ['Pages', String(result!.fileValidation.pages)] : null,
                        result!.fileValidation.fileSize ? ['Size', result!.fileValidation.fileSize] : null,
                      ] as [string, string][]).filter((r): r is [string, string] => r !== null).map(([k, v]) => (
                        <div key={k} className="dvm-fv-row">
                          <span>{k}</span><strong>{v}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* ── authenticity risk ── */}
                {result!.authenticityRisk && (
                  <div className="dvm-auth-risk" style={{
                    borderColor: result!.authenticityRisk === 'LOW' ? '#bbf7d0' : result!.authenticityRisk === 'MEDIUM' ? '#fde68a' : '#fecdd3',
                    background:  result!.authenticityRisk === 'LOW' ? '#f0fdf4' : result!.authenticityRisk === 'MEDIUM' ? '#fffbeb' : '#fff1f2',
                    color:       result!.authenticityRisk === 'LOW' ? '#15803d' : result!.authenticityRisk === 'MEDIUM' ? '#b45309' : '#be123c',
                  }}>
                    <ShieldAlert size={13} />
                    Authenticity Risk: <strong>{result!.authenticityRisk}</strong>
                    <span style={{ marginLeft: 'auto', fontSize: '0.68rem', opacity: 0.7 }}>
                      {result!.authenticityRisk === 'LOW' ? 'Document appears genuine' :
                       result!.authenticityRisk === 'MEDIUM' ? 'Manual review advised' :
                       'Do not approve without manual review'}
                    </span>
                  </div>
                )}

                {/* ── result message ── */}
                <p className="dvm-result-message">{result!.message}</p>
                {result!.verificationProvider && (
                  <p className="text-xs leading-5 text-slate-500">
                    AI provider: {result!.verificationProvider} ({result!.modelName}). Government verification: {result!.authorityVerified ? 'completed' : 'not performed'}.
                  </p>
                )}

                {/* ── suggested action ── */}
                {result!.suggestedAction && (
                  <div className="dvm-suggested-action">
                    <Info size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                    <div>
                      <p style={{ margin: '0 0 0.15rem', fontWeight: 600, fontSize: '0.75rem' }}>Suggested Action</p>
                      <p style={{ margin: 0, fontSize: '0.78rem' }}>{result!.suggestedAction}</p>
                    </div>
                  </div>
                )}

                {/* ── rescan ── */}
                <button className="dvm-rescan-btn" onClick={() => { setResult(null); setScanStage(-1); }}>
                  <RefreshCw size={12} /> Scan Again
                </button>
              </div>
            )}

            {/* ── ACTION BUTTONS ── */}
            {!actionDone && (
              <div className="dvm-actions">
                <p className="dvm-section-title" style={{ marginBottom: '0.5rem' }}>
                  Admin Decision
                </p>

                {/* low-confidence warning */}
                {hasScanResult && result!.confidence < 0.75 && (
                  <div className="dvm-low-conf-warn">
                    <AlertTriangle size={13} style={{ flexShrink: 0 }} />
                    Low confidence ({Math.round(result!.confidence * 100)}%). Please manually verify the document before approving.
                  </div>
                )}

                {/* notes toggle */}
                <button className="dvm-notes-toggle" onClick={() => setShowNotes(v => !v)}>
                  {showNotes ? 'Hide notes' : 'Add review notes (optional)'}
                </button>
                {showNotes && (
                  <textarea className="dvm-notes-input"
                    placeholder="Enter your review notes…"
                    value={notes} onChange={e => setNotes(e.target.value)} />
                )}

                <div className="dvm-action-btns">
                  <button className="dvm-btn-approve" disabled={acting || !url}
                    onClick={() => handleAction('VERIFIED')}>
                    {acting ? <Loader2 size={14} style={{ animation: 'spin 0.7s linear infinite' }} /> : <CheckCircle2 size={14} />}
                    Approve
                  </button>
                  <button className="dvm-btn-reject" disabled={acting}
                    onClick={() => handleAction('REJECTED')}>
                    <XCircle size={14} /> Reject
                  </button>
                  <button className="dvm-btn-reupload" disabled={acting}
                    onClick={() => handleAction('REUPLOAD_REQUESTED')}>
                    <RefreshCw size={13} /> Request Re-upload
                  </button>
                </div>
              </div>
            )}

          </div>
        </div>
      </div>
    </div>
  );
}
