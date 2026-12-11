import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';

function ThemeToggle() {
    const [theme, setTheme] = useState(() =>
        document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
    );

    const toggle = () => {
        const next = theme === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = next;
        try {
            localStorage.setItem('theme', next);
        } catch {
        }
        setTheme(next);
    };

    const label = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

    return (
        <button type="button" className="theme-toggle" onClick={toggle} aria-label={label} title={label}>
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
    );
}

export default ThemeToggle;