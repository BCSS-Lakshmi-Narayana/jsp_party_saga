import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import api from '../lib/api';
import { toast } from 'sonner';

const DashboardContext = createContext(null);

const CACHE_DURATION = 30 * 1000; // 30 seconds
const CACHE_KEY = 'dashboardCache_v3';

export const DashboardProvider = ({ children }) => {
  const [dashboardData, setDashboardData] = useState(null);
  const [lastFetchTime, setLastFetchTime] = useState(null);
  const [loading, setLoading] = useState(false);

  // fetchDashboardData reads these through refs so its identity never changes.
  // It used to depend on [dashboardData, lastFetchTime, loading], so every
  // completed fetch produced a new callback, which re-ran the page's polling
  // effect and restarted its timer (and fired another fetch). The in-flight
  // promise also lets overlapping callers share one request instead of piling
  // up five API calls per poll against an already slow server.
  const dataRef = useRef(null);
  const lastFetchRef = useRef(null);
  const inflightRef = useRef(null);
  dataRef.current = dashboardData;
  lastFetchRef.current = lastFetchTime;

  // Restore from localStorage on mount
  useEffect(() => {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (!cached) return;
      const parsed = JSON.parse(cached);
      if (parsed?.data && parsed?.ts) {
        setDashboardData(parsed.data);
        setLastFetchTime(parsed.ts);
      }
    } catch (error) {
      console.error('Failed to read dashboard cache:', error);
    }
  }, []);

  const fetchDashboardData = useCallback(async (forceRefresh = false) => {
    // Return cached data if available and not expired
    if (!forceRefresh && dataRef.current && lastFetchRef.current) {
      const timeSinceLastFetch = Date.now() - lastFetchRef.current;
      if (timeSinceLastFetch < CACHE_DURATION) {
        return dataRef.current;
      }
    }

    // One fetch at a time: callers arriving mid-flight share its result.
    if (inflightRef.current) return inflightRef.current;

    const run = (async () => {
    const isColdStart = !dataRef.current;
    if (isColdStart) setLoading(true);

    try {
      const [dashStatsRes, reportsStatsRes, grievancesStatsRes, sentimentRes, categoryAnalyticsRes] = await Promise.all([
        api.get('/alerts/dashboard-stats'),
        api.get('/reports/stats'),
        api.get('/grievances/dashboard-stats'),
        api.get('/grievances/sentiment-analytics').catch(() => ({ data: null })),
        api.get('/grievances/category-analytics').catch(() => ({ data: null }))
      ]);

      const { byPlatform, pendingByPlatform, viralByPlatform } = dashStatsRes.data;

      // Build alertData in the format the dashboard expects: { active: { all: N, twitter: N, ... }, ... }
      const statuses = ['active', 'acknowledged', 'escalated', 'false_positive'];
      const alertData = {};
      statuses.forEach(status => {
        alertData[status] = {};
        Object.keys(byPlatform).forEach(plat => {
          alertData[status][plat] = byPlatform[plat]?.[status] || 0;
        });
      });

      // Viral counts
      alertData.viral = viralByPlatform;

      // Pending report counts
      const alertPendingReportData = pendingByPlatform;

      // Reports from lightweight backend stats
      const reportData = reportsStatsRes.data?.byPlatform || {};

      // Grievances from lightweight backend stats
      const grievanceData = grievancesStatsRes.data?.byPlatform || {};

      const sentimentAnalytics = sentimentRes?.data || null;

      const newData = {
        alertData,
        alertPendingReportData,
        reportData,
        grievanceData,
        stateSummary: null,
        sentimentAnalytics,
        categoryAnalytics: categoryAnalyticsRes.data || null
      };

      dataRef.current = newData;
      lastFetchRef.current = Date.now();
      setDashboardData(newData);
      setLastFetchTime(lastFetchRef.current);
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ data: newData, ts: Date.now() }));
      } catch (error) {
        console.error('Failed to write dashboard cache:', error);
      }
      return newData;
    } catch (error) {
      toast.error('Failed to load dashboard data');
      console.error(error);
      return dataRef.current; // Return cached data on error
    } finally {
      if (isColdStart) setLoading(false);
    }
    })();

    inflightRef.current = run;
    try {
      return await run;
    } finally {
      inflightRef.current = null;
    }
  }, []);

  const refreshDashboard = useCallback(() => {
    return fetchDashboardData(true);
  }, [fetchDashboardData]);

  return (
    <DashboardContext.Provider value={{
      dashboardData,
      loading,
      fetchDashboardData,
      refreshDashboard,
      hasCachedData: !!dashboardData
    }}>
      {children}
    </DashboardContext.Provider>
  );
};

export const useDashboard = () => {
  const context = useContext(DashboardContext);
  if (!context) {
    throw new Error('useDashboard must be used within a DashboardProvider');
  }
  return context;
};

export default DashboardContext;
