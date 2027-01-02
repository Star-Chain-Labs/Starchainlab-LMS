'use client';
import { driver } from 'driver.js';

export const PAGE_TOURS_KEY = 'scl_page_tours_v1';
export const TOUR_ENABLED_KEY = 'scl_tour_enabled_v1';

export function isTourEnabled() {
  if (typeof localStorage === 'undefined') return true;
  try {
    return localStorage.getItem(TOUR_ENABLED_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setTourEnabled(on) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(TOUR_ENABLED_KEY, on ? '1' : '0');
  } catch {}
  if (!on) stopPageTour();
}

export function stopPageTour() {
  if (activeDriver) {
    try {
      activeDriver.destroy();
    } catch {}
    activeDriver = null;
  }
}

function readSeenMap() {
  try {
    const raw = localStorage.getItem(PAGE_TOURS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function hasSeenPageTour(pageKey) {
  if (!pageKey) return true;
  const map = readSeenMap();
  return !!map[pageKey];
}

export function markPageTourSeen(pageKey) {
  if (!pageKey) return;
  try {
    const map = readSeenMap();
    map[pageKey] = 1;
    localStorage.setItem(PAGE_TOURS_KEY, JSON.stringify(map));
  } catch {}
}

const PAGE_STEPS = {
  dashboard: [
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
  ],
  leads: [
    {
      element: '.crm-page-enter .crm-head-actions',
      popover: {
        title: 'Leads Quick Actions',
        description:
          'Yahan se Auto Call campaign start karein, Leads ko CSV me Export karein, Google Sheet / CSV se Import karein, ya naya Lead add karein.',
        side: 'bottom',
        align: 'end',
      },
    },
    {
      element: '.crm-page-enter .card .input-icon',
      popover: {
        title: 'Search & Multi-Filters',
        description:
          'Name, phone ya email se turant search karein, aur Owner, Stage, Priority (Cold/Warm/Hot/Very Hot), Ad Set, Created Date aur Sort options se leads filter karein.',
        side: 'bottom',
        align: 'start',
      },
    },
    {
      element: '.crm-page-enter .ant-table-thead',
      popover: {
        title: 'Click Any Header to Sort',
        description:
          'Kisi bhi column header par 1st click se Ascending, 2nd click se Descending aur 3rd click se Default order me sort karein.',
        side: 'bottom',
        align: 'center',
      },
    },
    {
      element: '.crm-page-enter .ant-table-tbody tr',
      popover: {
        title: 'Lead Row, Priority & Quick Actions',
        description:
          'Row par click karke Lead Detail kholein, right-click se context menu kholein, Priority dropdown se Hot/Warm/Cold set karein, ya seedhe Call / Estimate / WhatsApp karein.',
        side: 'top',
        align: 'center',
      },
    },
  ],
  leaddetail: [
    {
      element: '.crm-page-enter .crm-head-actions',
      popover: {
        title: 'Lead Detail Quick Actions',
        description:
          'Yahan se Lead ko call karein, WhatsApp kholein, AI Call lagayein, Google Meet schedule karein, ya Lead edit/delete karein.',
        side: 'bottom',
        align: 'end',
      },
    },
    {
      element: '.crm-page-enter .card',
      popover: {
        title: 'Lead Profile, Stage & Priority',
        description:
          'Lead ka phone, owner, deal value, follow-up date, Calendar sync, Stage aur Follow-up Priority (Cold / Warm / Hot / Very Hot) yahan se manage karein.',
        side: 'bottom',
        align: 'start',
      },
    },
    {
      element: '.crm-page-enter',
      popover: {
        title: 'Timeline, Notes, Payments & Quotations',
        description:
          'Niche poori Call/Chat/Note history, AI call recordings, Estimates/Invoices, Payment verification aur Quotation PDFs ek jagah milte hain.',
        side: 'top',
        align: 'center',
      },
    },
  ],
  pipeline: [
    {
      element: '.crm-page-enter .card',
      popover: {
        title: 'Pipeline Search & Filters',
        description:
          'Name/phone search, Owner filter, Created/Follow-up Date filter aur Priority pills (Cold, Warm, Hot, Very Hot) se Kanban board filter karein.',
        side: 'bottom',
        align: 'center',
      },
    },
    {
      element: '.crm-page-enter .kanban-list-items',
      popover: {
        title: 'Assignment, WIP & Pipeline Stages',
        description:
          'Cards ko drag-and-drop karke stage badlein, ya card ke andar se Priority, Created Date, Follow-up, Stage dropdown aur Estimate button use karein.',
        side: 'right',
        align: 'start',
      },
    },
  ],
  follow: [
    {
      element: '.crm-page-enter .stat-grid',
      popover: {
        title: 'Follow-ups Summary',
        description:
          'Overdue, Due Today, Upcoming aur Hot/Very Hot follow-ups ka live count yahan dikhta hai.',
        side: 'bottom',
        align: 'center',
      },
    },
    {
      element: '.crm-page-enter .card',
      popover: {
        title: 'Interactive Follow-ups Timeline',
        description:
          'Ek hi graph me har date ke Overdue, Today/Upcoming aur Priority curves dekhein. Kisi bhi date par hover karke breakdown dekhein aur pills se lines toggle karein.',
        side: 'bottom',
        align: 'center',
      },
    },
  ],
  waweb: [
    {
      element: '.crm-page-enter',
      popover: {
        title: 'WhatsApp Web & AI Auto-Reply',
        description:
          'Live WhatsApp chats dekhein, AI assistant pause/resume karein, templates/quotations bhejein aur chats se seedhe CRM Leads link ya create karein.',
        side: 'top',
        align: 'center',
      },
    },
  ],
  gmail: [
    {
      element: '.crm-page-enter',
      popover: {
        title: 'Gmail Inbox & CRM Sync',
        description:
          'Emails padhein, compose karein, labels lagayein, aur client emails ko seedhe CRM leads aur payment confirmations ke saath link karein.',
        side: 'top',
        align: 'center',
      },
    },
  ],
  calls: [
    {
      element: '.crm-page-enter',
      popover: {
        title: 'Calls & AI Transcription',
        description:
          'Sabhi inbound/outbound calls, recordings, aur AI-generated call summaries dekhein. Koi bhi audio file upload karke transcribe bhi kar sakte hain.',
        side: 'top',
        align: 'center',
      },
    },
  ],
  tree: [
    {
      element: '.crm-page-enter',
      popover: {
        title: 'Number Tree',
        description:
          'WhatsApp numbers aur lead sources ka visual tree breakdown yahan dikhta hai — kisi bhi node par click karke leads drill-down karein.',
        side: 'top',
        align: 'center',
      },
    },
  ],
  billing: [
    {
      element: '.crm-page-enter',
      popover: {
        title: 'Billing, Estimates & Invoices',
        description:
          'Estimates aur Invoices manage karein, PDF WhatsApp/Email par bhejein aur Estimate ko Invoice me convert karein.',
        side: 'top',
        align: 'center',
      },
    },
  ],
  upiPayments: [
    {
      element: '.crm-page-enter',
      popover: {
        title: 'UPI Payments & Verification',
        description:
          'UPI payment links banayein, client screenshots/UTRs verify karein aur received payments track karein.',
        side: 'top',
        align: 'center',
      },
    },
  ],
  quotations: [
    {
      element: '.crm-page-enter',
      popover: {
        title: 'Quotations Builder',
        description:
          'Rich quotations banayein, PDF download karein aur seedhe WhatsApp ya Email par clients ko bhejein.',
        side: 'top',
        align: 'center',
      },
    },
  ],
  adreport: [
    {
      element: '.crm-page-enter',
      popover: {
        title: 'Meta Ads Report',
        description:
          'Har campaign aur ad set ka Spend, Meta Leads, Cost Per Lead (CPL) aur Won Revenue ROI yahan track hota hai.',
        side: 'top',
        align: 'center',
      },
    },
  ],
  users: [
    {
      element: '.crm-page-enter',
      popover: {
        title: 'Team & Numbers',
        description:
          'Sales team members, roles, active status aur WhatsApp / Callyzer calling numbers yahan configure karein.',
        side: 'top',
        align: 'center',
      },
    },
  ],
  integrations: [
    {
      element: '.crm-page-enter',
      popover: {
        title: 'Integrations & AI Playbook',
        description:
          'WhatsApp Cloud API, AI Voice Agent & Playbook (Demo links, Escalation numbers), Exotel, Gmail, Meta Ads aur Google Sheets yahan connect karein.',
        side: 'top',
        align: 'center',
      },
    },
  ],
  notifications: [
    {
      element: '.crm-page-enter',
      popover: {
        title: 'Notifications & Alerts',
        description:
          'Overdue follow-ups, incoming leads, payment alerts aur AI call updates yahan real-time milte hain.',
        side: 'top',
        align: 'center',
      },
    },
  ],
  trash: [
    {
      element: '.crm-page-enter',
      popover: {
        title: 'Trash & Recovery',
        description:
          'Delete kiye gaye leads yahan safe rehte hain — zaroorat padne par restore karein ya permanently delete karein.',
        side: 'top',
        align: 'center',
      },
    },
  ],
};

let activeDriver = null;

export function startPageTour(pageKey = 'dashboard', { force = false } = {}) {
  if (typeof document === 'undefined' || !pageKey) return;
  if (!force && (!isTourEnabled() || hasSeenPageTour(pageKey))) return;

  const rawSteps = PAGE_STEPS[pageKey] || [
    {
      element: '.crm-page-enter',
      popover: {
        title: 'Page Guide',
        description: 'Is page ke sabhi controls aur records yahan se manage karein.',
        side: 'top',
        align: 'center',
      },
    },
  ];

  const steps = rawSteps.filter((s) => !s.element || document.querySelector(s.element));
  if (!steps.length) return;

  if (activeDriver) {
    try {
      activeDriver.destroy();
    } catch {}
    activeDriver = null;
  }

  const drv = driver({
    showProgress: true,
    animate: true,
    allowClose: true,
    showButtons: ['next', 'previous'],
    overlayOpacity: 0.45,
    stagePadding: 6,
    stageRadius: 10,
    nextBtnText: 'Next →',
    prevBtnText: '← Previous',
    doneBtnText: 'Done',
    steps,
    onPopoverRender: (popover) => {
      const footer = popover?.footerButtons;
      if (!footer || footer.querySelector('.crm-tour-skip-btn')) return;
      const skipBtn = document.createElement('button');
      skipBtn.type = 'button';
      skipBtn.className = 'crm-tour-skip-btn';
      skipBtn.textContent = 'Skip';
      skipBtn.style.cssText =
        'margin-right:auto;background:transparent;border:1px solid #cbd5e1;color:#475569;border-radius:6px;padding:4px 10px;font-size:12px;font-weight:600;cursor:pointer;';
      skipBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        markPageTourSeen(pageKey);
        drv.destroy();
      };
      footer.prepend(skipBtn);
    },
    onDestroyed: () => {
      markPageTourSeen(pageKey);
      if (activeDriver === drv) activeDriver = null;
    },
  });

  activeDriver = drv;
  drv.drive();
}

export const startDashboardTour = (opts) => startPageTour('dashboard', opts);
