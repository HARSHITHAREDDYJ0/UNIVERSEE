import { useState } from 'react';
import { Login } from './components/Login';
import { MainDashboard } from './components/MainDashboard';

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [user, setUser] = useState<any>(null);

  const handleLogin = (userData: any) => {
    setUser(userData);
    setIsAuthenticated(true);
  };

  const handleLogout = () => {
    setUser(null);
    setIsAuthenticated(false);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-purple-900 to-slate-900">
      {!isAuthenticated ? (
        <Login onLogin={handleLogin} />
      ) : (
        <MainDashboard user={user} onLogout={handleLogout} />
      )}
    </div>
  );
}
