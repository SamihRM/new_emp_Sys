import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabase';
import { Clock, LogOut } from 'lucide-react';
import type { Location, AttendanceRecord } from '../../types/database';
import { useTranslation } from 'react-i18next';
import LanguageSelector from '../../components/LanguageSelector';

export default function EmployeeDashboard() {
  const { user, signOut } = useAuth();
  const { t, i18n } = useTranslation();

  const [locations, setLocations] = useState<Location[]>([]);
  const [selectedLocation, setSelectedLocation] = useState<string>('');
  const [task, setTask] = useState<string>('');
  const [comments, setComments] = useState<string>('');
  const [activeRecord, setActiveRecord] = useState<AttendanceRecord | null>(null);
  const [monthlyHours, setMonthlyHours] = useState<number>(0);

  // single source of truth for current user id
  const uid = user?.id ?? null;

  // --- Fetch locations
  const fetchLocations = useCallback(async () => {
    const { data, error } = await supabase.from('locations').select('*').order('name');
    if (error) {
      console.error('Error fetching locations:', error);
      return;
    }
    setLocations(data || []);
  }, []);

  // --- Fetch latest active record (check_out IS NULL)
  const fetchActiveRecord = useCallback(async () => {
    if (!uid) return;
    const { data, error } = await supabase
      .from('attendance_records')
      .select('*')
      .eq('profile_id', uid)
      .is('check_out', null)
      .order('check_in', { ascending: false })
      .limit(1)
      .maybeSingle(); // 0 or 1 row; avoids 406

    if (error) {
      console.error('Error fetching active record:', error);
      return;
    }
    setActiveRecord(data ?? null);
  }, [uid]);

  // --- Calculate monthly hours from checked-out records
  const calculateMonthlyHours = useCallback(async () => {
    if (!uid) return;

    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const { data, error } = await supabase
      .from('attendance_records')
      .select('check_in, check_out')
      .eq('profile_id', uid)
      .gte('check_in', startOfMonth.toISOString())
      .not('check_out', 'is', null);

    if (error) {
      console.error('Error calculating monthly hours:', error);
      return;
    }

    const total = (data || []).reduce((acc, r) => {
      const cin = new Date(r.check_in).getTime();
      const cout = new Date(r.check_out as string).getTime();
      return acc + (cout - cin) / 3_600_000; // ms -> hours
    }, 0);

    setMonthlyHours(total);
  }, [uid]);

  // mount & when uid changes
  useEffect(() => {
    fetchLocations();
  }, [fetchLocations]);

  useEffect(() => {
    fetchActiveRecord();
    calculateMonthlyHours();
  }, [fetchActiveRecord, calculateMonthlyHours]);

  // --- Check In
  async function handleCheckIn() {
    if (!uid || !selectedLocation) return;

    // UX pre-check (DB unique index still enforces)
    const { data: existing } = await supabase
      .from('attendance_records')
      .select('id')
      .eq('profile_id', uid)
      .is('check_out', null)
      .limit(1);

    if (existing?.length) {
      alert(t('dashboard.activeShiftExists') || 'You already have an active shift. Please check out first.');
      return;
    }

    const { error } = await supabase.from('attendance_records').insert([
      {
        profile_id: uid,
        location_id: selectedLocation,
        check_in: new Date().toISOString(),
        task: task || null,
        comments: comments || null,
      },
    ]);

    if (error) {
      console.error('Error checking in:', error);
      return;
    }

    await fetchActiveRecord(); // refresh UI
    setSelectedLocation('');
    setTask('');
    setComments('');
  }

  // --- Check Out
  async function handleCheckOut() {
    if (!uid || !activeRecord) return;

    const { error } = await supabase
      .from('attendance_records')
      .update({ check_out: new Date().toISOString() })
      .eq('id', activeRecord.id)
      .eq('profile_id', uid);

    if (error) {
      console.error('Error checking out:', error);
      return;
    }

    setActiveRecord(null);
    await calculateMonthlyHours();
  }

  return (
    <div className="min-h-screen bg-gray-100">
      {/* NAV BAR */}
      <nav className="bg-white shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between h-16">
            <div className="flex items-center gap-4">
              <h1 className="text-xl font-bold text-gray-800">{t('dashboard.employee')}</h1>
            </div>
            <div className="flex items-center gap-3">
              {/* Optional global language switcher */}
              <LanguageSelector />
              <span className="text-gray-700">
                {user?.first_name} {user?.last_name}
              </span>
              <button
                onClick={() => signOut()}
                className="inline-flex items-center px-3 py-2 border border-transparent text-sm leading-4 font-medium rounded-md text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
              >
                <LogOut className="w-4 h-4 mr-2" />
                {t('dashboard.signOut')}
              </button>
            </div>
          </div>
        </div>
      </nav>

      {/* MAIN CONTENT */}
      <main className="max-w-7xl mx-auto py-6 sm:px-6 lg:px-8">
        <div className="md:grid md:grid-cols-3 md:gap-6">
          {/* Left Panel: Monthly Overview */}
          <div className="md:col-span-1">
            <div className="bg-white shadow rounded-lg p-6">
              <h2 className="text-lg font-medium text-gray-900 mb-4">{t('dashboard.monthlyOverview')}</h2>
              <div className="flex items-center justify-between">
                <Clock className="w-8 h-8" />
                <div className="text-right">
                  <p className="text-sm text-gray-500">{t('dashboard.totalHours')}</p>
                  <p className="text-2xl font-semibold text-gray-900">{monthlyHours.toFixed(2)}h</p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Panel: Check In / Check Out */}
          <div className="mt-5 md:mt-0 md:col-span-2">
            <div className="bg-white shadow rounded-lg">
              <div className="px-4 py-5 sm:p-6">
                <h2 className="text-lg font-medium text-gray-900 mb-4">
                  {activeRecord ? t('dashboard.activeShift') : t('dashboard.startNewShift')}
                </h2>

                {activeRecord ? (
                  <div>
                    <p className="text-sm text-gray-500 mb-4">
                      {t('dashboard.Checked in since')}:{' '}
                      {new Date(activeRecord.check_in).toLocaleString(i18n.language || 'de-DE')}
                    </p>
                    <button
                      onClick={handleCheckOut}
                      className="inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-md text-white bg-red-600 hover:bg-red-700"
                    >
                      <Clock className="w-4 h-4 mr-2" />
                      {t('dashboard.checkOut')}
                    </button>
                  </div>
                ) : (
                  <form className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-700">
                        {t('dashboard.locations')}
                      </label>
                      <select
                        value={selectedLocation}
                        onChange={(e) => setSelectedLocation(e.target.value)}
                        className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
                      >
                        <option value="">{t('dashboard.selectLocation')}</option>
                        {locations.map((location) => (
                          <option key={location.id} value={location.id}>
                            {location.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700">
                        {t('dashboard.Task')}
                      </label>
                      <input
                        type="text"
                        value={task}
                        onChange={(e) => setTask(e.target.value)}
                        className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
                        placeholder={t('dashboard.task description')}
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700">
                        {t('dashboard.notes')}
                      </label>
                      <textarea
                        value={comments}
                        onChange={(e) => setComments(e.target.value)}
                        rows={3}
                        className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
                        placeholder={t('dashboard.optionalNotes')}
                      />
                    </div>

                    <button
                      type="button"
                      onClick={handleCheckIn}
                      disabled={!selectedLocation}
                      className="inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-md text-white bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400"
                    >
                      <Clock className="w-4 h-4 mr-2" />
                      {t('dashboard.checkIn')}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}