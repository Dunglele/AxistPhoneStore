import { Link } from 'react-router-dom';

export function Navbar() {
  return (
    <nav className="flex items-center justify-between px-6 py-4 bg-background border-b border-border">
      <div className="font-bold text-xl">
        <Link to="/" className="text-foreground hover:text-primary transition-colors">
          axistphonestore
        </Link>
      </div>
      <div className="flex items-center gap-6 text-sm font-medium">
        <Link to="/" className="text-muted-foreground hover:text-foreground transition-colors">
          Home
        </Link>
        <Link to="/about" className="text-muted-foreground hover:text-foreground transition-colors">
          About
        </Link>
        <Link to="/contact" className="text-muted-foreground hover:text-foreground transition-colors">
          Contact
        </Link>
        <Link to="/login" className="text-muted-foreground hover:text-foreground transition-colors">
          Login
        </Link>
        <Link to="/signup" className="text-muted-foreground hover:text-foreground transition-colors">
          Sign Up
        </Link>
        <Link to="/dashboard" className="text-primary font-semibold hover:underline">
          Dashboard →
        </Link>
      </div>
    </nav>
  );
}
