'use client';
export default function Error({reset}){return <div className="center"><h2>Something went wrong</h2><p>Please reload the page. Your data is safe in the browser.</p><button className="btn" onClick={reset}>Try again</button></div>}
