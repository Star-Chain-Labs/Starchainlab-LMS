'use client';

export default function NotFoundView({ badPath = '', onHome, fullPage = false }) {
  const goHome = () => {
    if (typeof onHome === 'function') {
      onHome();
    } else if (typeof window !== 'undefined') {
      window.location.href = '/dashboard';
    }
  };

  const goBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back();
    } else {
      goHome();
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
        minHeight: fullPage ? '100dvh' : '68vh',
        padding: 24,
        background: fullPage ? '#f8fafc' : 'transparent',
      }}
    >
      <div className="card border shadow-sm" style={{ maxWidth: 460, width: '100%', borderRadius: 16, textAlign: 'center', margin: '0 auto' }}>
        <div className="card-body p-4 p-md-5" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
          <img src="/logo.png" alt="StarChain Labs" style={{ height: 32, display: 'block', margin: '0 auto 14px' }} />
          <div
            style={{
              width: 68,
              height: 68,
              borderRadius: '50%',
              background: '#fef2f2',
              color: '#e41f07',
              fontSize: 28,
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 14px',
            }}
          >
            404
          </div>
          <h4 className="fw-bold text-dark mb-2">Page Not Found</h4>
          <p className="text-muted mb-3" style={{ fontSize: 14 }}>
            {badPath
              ? <>The page <code className="px-1 py-0 rounded bg-light text-danger">{badPath}</code> does not exist or may have been moved.</>
              : 'The page you are looking for does not exist or may have been moved.'}
          </p>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-outline-light shadow-sm" onClick={goBack}>
              <i className="ti ti-arrow-left me-1" />Go Back
            </button>
            <button type="button" className="btn btn-primary" onClick={goHome}>
              <i className="ti ti-home me-1" />Go to Dashboard
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
