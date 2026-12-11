import { BrowserRouter, Routes, Route } from 'react-router-dom';

import Layout from './components/layout/Layout';
import ProtectedRoute from './components/common/ProtectedRoute';
import ManualLocationPicker from './components/location/ManualLocationPicker';

import Home from './pages/Home';
import Login from './pages/Login';
import Register from './pages/Register';
import Feed from './pages/Feed';
import CreatePost from './pages/CreatePost';
import PostDetails from './pages/PostDetails';
import EditPost from './pages/EditPost';
import Profile from './pages/Profile';
import ModDashboard from './pages/ModDashboard';
import Notifications from './pages/Notifications';
import NotFound from './pages/NotFound';

import { LocationProvider, useLocationContext } from './context/LocationContext';

function AppContent() {
  const { pickerOpen, setManualLocation, closePicker } = useLocationContext();

  return (
    <>
      {pickerOpen && (
        <ManualLocationPicker onSelect={setManualLocation} onClose={closePicker} />
      )}

      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/posts/:id" element={<PostDetails />} />

          <Route element={<ProtectedRoute />}>
            <Route path="/feed" element={<Feed />} />
            <Route path="/create-post" element={<CreatePost />} />
            <Route path="/posts/:id/edit" element={<EditPost />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/notifications" element={<Notifications />} />
          </Route>

          <Route element={<ProtectedRoute roles={['MODERATOR']} />}>
            <Route path="/moderation" element={<ModDashboard />} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </>
  );
}

function App() {
  return (
    <LocationProvider>
      <BrowserRouter>
        <AppContent />
      </BrowserRouter>
    </LocationProvider>
  );
}

export default App;