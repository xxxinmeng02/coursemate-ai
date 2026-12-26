"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="route-error">
      <span className="state-icon error-icon">!</span>
      <h1>页面出错了</h1>
      <p>可以重试一次。如果还是不行，请刷新页面。</p>
      <button className="button primary" type="button" onClick={reset}>重试</button>
    </main>
  );
}