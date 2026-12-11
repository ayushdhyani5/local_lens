import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { MapPin, LogOut, User, PlusCircle, ShieldCheck, Menu, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import ThemeToggle from './ThemeToggle';
import NotificationBell from '../notifications/NotificationBell';
import './Navbar.css';

function Navbar() {
    const { user, loading, logout } = useAuth();
    const navigate = useNavigate();
    const [menuOpen, setMenuOpen] = useState(false);

    const handleLogout = async () => {
        try {
            await logout();
        } finally {
            navigate('/login');
        }
    };

    return (
        <nav className="navbar">
            <NavLink to="/" className="navbar-brand" onClick={() => setMenuOpen(false)}>
                <MapPin size={22} />
                <span>LocalLens</span>
            </NavLink>

            <div className={`navbar-links ${menuOpen ? 'open' : ''}`} onClick={() => setMenuOpen(false)}>
                <NavLink to="/feed">Feed</NavLink>

                {!loading && user && (
                    <>
                        <NavLink to="/create-post">
                            <PlusCircle size={16} />
                            Create Post
                        </NavLink>

                        {user.role === 'MODERATOR' && (
                            <NavLink to="/moderation">
                                <ShieldCheck size={16} />
                                Moderation
                            </NavLink>
                        )}

                        <NavLink to="/profile">
                            <User size={16} />
                            {user.name}
                        </NavLink>

                        <button type="button" className="navbar-logout" onClick={handleLogout}>
                            <LogOut size={16} />
                            Logout
                        </button>
                    </>
                )}

                {!loading && !user && (
                    <>
                        <NavLink to="/login">Login</NavLink>
                        <NavLink to="/register">Register</NavLink>
                    </>
                )}
            </div>

            <div className="navbar-right">
                {!loading && user && <NotificationBell />}
                <ThemeToggle />
                <button
                    type="button"
                    className="navbar-menu-btn"
                    onClick={() => setMenuOpen((open) => !open)}
                    aria-label={menuOpen ? 'Close menu' : 'Open menu'}
                    aria-expanded={menuOpen}
                >
                    {menuOpen ? <X size={20} /> : <Menu size={20} />}
                </button>
            </div>
        </nav>
    );
}

export default Navbar;