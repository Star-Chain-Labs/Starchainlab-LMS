'use client';
import { driver } from 'driver.js';

export const DASH_TOUR_KEY = 'scl_dash_tour_done_v1';

export function startDashboardTour() {
  if (typeof document === 'undefined') return;

  const candidates = [
    {
      element: '[data-tour="dash-actions"]',
      popover: {
        title: 'Quick Actions & Layout Controls',
        description:
          'Yahan se turant naya Lead add karein, Follow-up set karein, Estimate banayein, AI Calling kholein, ya Dashboard layout ko Undo/Redo aur Reset karein.',
        side: 'bottom',
        align: 'end',
      },
    },
    {
      element: '[data-tour="stat-card"]',
      popover: {
        title: 'Live KPI Stat Cards',
        description:
          'Total Leads, Open Pipeline, Won Revenue, Payments aur Overdue counts ek nazar me. Kisi bhi card par click karke details kholein, ya drag karke kisi graph par drop karein compare karne ke liye!',
        side: 'bottom',
        align: 'start',
      },
    },
    {
      element: '[data-tour="graph-card"]',
      popover: {
        title: 'Interactive Graphs & Drill-Down',
        description:
          'Dropdown se graph style badlein (Timeline, Column, Donut, Area, Line, Funnel, Radar). Status / Priority / Stage / Owner pills se data group karein aur "⛶" button se full-screen records dekhein.',
        side: 'top',
        align: 'center',
      },
    },
    {
      element: '[data-tour="followups-widget"]',
      popover: {
        title: 'Follow-ups Timeline (Status & Priority)',
        description:
          'Ek hi graph me har date ke Overdue, Today/Upcoming aur Very Hot, Hot, Warm, Cold leads dekhein. Kisi bhi date par hover karne par poora breakdown card dikhega.',
        side: 'top',
        align: 'center',
      },
    },
    {
      element: '[data-tour="team-widget"]',
      popover: {
        title: 'Team Performance Leaderboard',
        description:
          'Har sales executive ke Total Leads, Open Pipeline, Won Deals, Revenue aur Overdue follow-ups yahan live track hote hain.',
        side: 'top',
        align: 'center',
      },
    },
    {
      element: '[data-tour="dash-grid"]',
      popover: {
        title: 'Drag, Resize & Customize',
        description:
          'Har widget ke top bar ko pakad kar move karein, corner se resize karein, ya sidebar se koi bhi naya metric drag karke Dashboard par pin karein.',
        side: 'top',
        align: 'center',
      },
    },
  ];

  const steps = candidates.filter((s) => document.querySelector(s.element));
  if (!steps.length) return;

  const drv = driver({
    showProgress: true,
    animate: true,
    allowClose: true,
    overlayOpacity: 0.45,
    stagePadding: 6,
    stageRadius: 10,
    nextBtnText: 'Next →',
    prevBtnText: '← Back',
    doneBtnText: 'Got it!',
    steps,
    onDestroyed: () => {
      try {
        localStorage.setItem(DASH_TOUR_KEY, '1');
      } catch {}
    },
  });

  drv.drive();
}
