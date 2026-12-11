import { Outlet } from 'react-router-dom';
import Navbar from './Navbar';
import './Layout.css';

function Layout() {
    return (
        <>
            <Navbar />
            <main className="layout-main">
                <Outlet />
            </main>
        </>
    );
}

export default Layout;



