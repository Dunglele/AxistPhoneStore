
import { toast } from 'react-toastify';
import { Button } from '../../components/ui/button';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api, errorMessage } from '../../api/client';

export function Home() {
  const [health, setHealth] = useState('Ready to test');
  const [checking, setChecking] = useState(false);
  async function checkHealth() {
    setChecking(true);
    try { const { data } = await api.get('/health'); setHealth(data.message); }
    catch (err) { setHealth(errorMessage(err)); }
    finally { setChecking(false); }
  }
  

  return (
    <div className="max-w-6xl mx-auto space-y-12 pb-12">
      {/* 1. Hero Section */}
      <section className="pt-2 sm:pt-4 space-y-5">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/60 px-3.5 py-1 text-xs font-medium text-muted-foreground shadow-xs">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            MERN 2026 Edition (React 19 + Express 5 + MongoDB)
          </span>
        </div>
        <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-foreground leading-[1.12]">
          Production MERN stack architecture, engineered for velocity.
        </h1>
        <p className="text-lg sm:text-xl text-muted-foreground max-w-3xl leading-relaxed">
          A modern foundation with React 19, Express 5 REST API, and MongoDB. Clean separation of concerns with predictable developer ergonomics.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          
          <Link
            to="/dashboard"
            className="inline-flex items-center justify-center rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs hover:bg-primary/90 transition-colors"
          >
            Open Dashboard
          </Link>
          <Link
            to="/signup"
            className="inline-flex items-center justify-center rounded-full border border-border bg-background px-6 py-2.5 text-sm font-medium text-foreground hover:bg-muted transition-colors"
          >
            Create Account
          </Link>
          <Link
            to="/login"
            className="inline-flex items-center justify-center rounded-full border border-border bg-background px-6 py-2.5 text-sm font-medium text-foreground hover:bg-muted transition-colors"
          >
            Sign In
          </Link>
        </div>
      </section>

      {/* 2. Interactive Terminal Quickstart Card */}
      <div className="rounded-2xl border border-border bg-card shadow-xs overflow-hidden">
        <div className="flex items-center justify-between border-b border-border bg-muted/30 px-4 py-3 text-xs font-mono text-muted-foreground">
          <div className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-red-400" />
            <span className="h-3 w-3 rounded-full bg-amber-400" />
            <span className="h-3 w-3 rounded-full bg-emerald-400" />
          </div>
          <span>quickstart.sh</span>
        </div>
        <div className="p-5 font-mono text-xs sm:text-sm leading-relaxed space-y-1.5 text-foreground bg-card">
          <div className="text-muted-foreground">$ npm run dev</div>
          <div className="text-emerald-600 dark:text-emerald-400">Client: http://localhost:3000/</div>
          <div className="text-emerald-600 dark:text-emerald-400">API: http://localhost:5000/api</div>
          <div className="text-muted-foreground">MongoDB: Connected</div>
        </div>
      </div>

      {/* 3. Live Connectivity Lab & Addons */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-border bg-card p-6 shadow-xs flex flex-col justify-between">
          <div>
            <h3 className="text-base font-semibold text-card-foreground">Full-Stack Connectivity</h3>
            <p className="mt-1.5 text-xs sm:text-sm text-muted-foreground">
              Verify cross-origin Axios calls and Express 5 error handling.
            </p>
          </div>
          <div className="mt-6 space-y-3">
            <Button disabled={checking} onClick={checkHealth} className="w-full rounded-xl">{checking ? 'Connecting...' : 'Check API Health'}</Button>
            <p role="status" className="text-xs font-medium text-foreground">
              Status: {health}
            </p>
          </div>
        </div>

        

        
        <div className="rounded-2xl border border-border bg-card p-6 shadow-xs flex flex-col justify-between">
          <div>
            <h3 className="text-base font-semibold text-card-foreground">Notifications</h3>
            <p className="mt-1.5 text-xs sm:text-sm text-muted-foreground">
              Toast notifications ready for user actions and form events.
            </p>
          </div>
          <div className="mt-6">
            <Button variant="outline" onClick={() => toast.success('React Toastify is working')} className="w-full rounded-xl">Trigger Notification</Button>
          </div>
        </div>
      </section>

      {/* 4. Architecture Showcase */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-border bg-card p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-card-foreground">React 19 & Vite</h3>
          <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
            Instant HMR with optimized production bundling and modern React patterns.
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-card-foreground">Express 5 Backend</h3>
          <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
            Native async route handling with Helmet security headers and CORS policy.
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-card-foreground">MongoDB & Mongoose</h3>
          <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
            Clean schemas with structured data access and transaction support.
          </p>
        </div>
      </section>
    </div>
  );
}
