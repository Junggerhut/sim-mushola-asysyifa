(function () {
  const shell = document.getElementById('app-shell');
  const sidebar = document.getElementById('app-sidebar');
  const collapseBtn = document.getElementById('sidebar-collapse');
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  const backdrop = document.getElementById('drawer-backdrop');

  // Desktop sidebar collapse toggle
  if (shell && collapseBtn) {
    try {
      if (localStorage.getItem('sim_sidebar_collapsed') === '1') {
        shell.classList.add('is-collapsed');
        collapseBtn.setAttribute('aria-expanded', 'false');
      }
    } catch (_e) {
      // ignore storage errors
    }

    collapseBtn.addEventListener('click', () => {
      const collapsed = shell.classList.toggle('is-collapsed');
      collapseBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      try {
        localStorage.setItem('sim_sidebar_collapsed', collapsed ? '1' : '0');
      } catch (_e) {
        // ignore storage errors
      }
    });
  }

  // Mobile drawer open/close with Escape & focus restoration
  function closeMobileDrawer() {
    if (!sidebar || !backdrop) return;
    sidebar.classList.remove('is-open');
    backdrop.classList.remove('is-open');
    if (mobileMenuBtn) {
      mobileMenuBtn.setAttribute('aria-expanded', 'false');
      mobileMenuBtn.focus();
    }
  }

  if (mobileMenuBtn && sidebar && backdrop) {
    mobileMenuBtn.addEventListener('click', () => {
      const opening = !sidebar.classList.contains('is-open');
      sidebar.classList.toggle('is-open', opening);
      backdrop.classList.toggle('is-open', opening);
      mobileMenuBtn.setAttribute('aria-expanded', opening ? 'true' : 'false');
      if (opening) {
        const firstLink = sidebar.querySelector('a, button');
        if (firstLink) firstLink.focus();
      }
    });

    backdrop.addEventListener('click', closeMobileDrawer);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && sidebar.classList.contains('is-open')) {
        closeMobileDrawer();
      }
    });
  }

  // One-click demo role autofill on /login
  document.querySelectorAll('[data-fill-user]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const u = document.getElementById('username');
      const p = document.getElementById('password');
      if (u && p) {
        u.value = btn.getAttribute('data-fill-user') || '';
        p.value = btn.getAttribute('data-fill-pass') || '';
        u.focus();
      }
    });
  });

  // Print report buttons
  document.querySelectorAll('[data-print-btn]').forEach((btn) => {
    btn.addEventListener('click', () => window.print());
  });

  // Kas Keluar: dynamic approval warning + asset linkage subform
  const keluarForm = document.getElementById('form-kas-keluar');
  if (keluarForm) {
    const jumlahInput = document.getElementById('jumlah');
    const pengajuanSelect = document.getElementById('pengajuan_id');
    const approvalNotice = document.getElementById('approval-notice');
    const asetToggle = document.getElementById('is_pembelian_aset');
    const asetFields = document.getElementById('aset-fields');
    const ketInput = document.getElementById('keterangan');

    const updateApprovalState = () => {
      const val = Number(jumlahInput ? jumlahInput.value : 0);
      const needsApproval = val > 100000;
      if (approvalNotice) approvalNotice.hidden = !needsApproval;
      if (pengajuanSelect) pengajuanSelect.required = needsApproval;
    };

    if (jumlahInput) {
      jumlahInput.addEventListener('input', updateApprovalState);
      updateApprovalState();
    }

    if (pengajuanSelect && jumlahInput && ketInput) {
      pengajuanSelect.addEventListener('change', () => {
        const opt = pengajuanSelect.options[pengajuanSelect.selectedIndex];
        if (!opt || !opt.value) return;
        const est = opt.getAttribute('data-biaya');
        const desc = opt.getAttribute('data-keperluan');
        if (est && !jumlahInput.value) jumlahInput.value = est;
        if (desc && !ketInput.value) ketInput.value = desc;
        updateApprovalState();
      });
    }

    if (asetToggle && asetFields) {
      const syncAssetFields = () => {
        const checked = asetToggle.checked;
        asetFields.hidden = !checked;
        asetFields.querySelectorAll('input').forEach((inp) => {
          inp.required = checked;
        });
      };
      asetToggle.addEventListener('change', syncAssetFields);
      syncAssetFields();
    }
  }

  // Modal dialogs
  let lastTrigger = null;
  document.querySelectorAll('[data-dialog-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-dialog-open');
      const dlg = document.getElementById(targetId);
      if (!dlg) return;
      lastTrigger = btn;

      const form = dlg.querySelector('form');
      const action = btn.getAttribute('data-action');
      if (form && action) form.setAttribute('action', action);

      const titleText = btn.getAttribute('data-title');
      const titleEl = dlg.querySelector('[data-dialog-title]');
      if (titleEl && titleText) titleEl.textContent = titleText;

      const fieldsAttr = ['nama_barang', 'jumlah', 'tahun_perolehan', 'kondisi', 'lokasi', 'tanggal', 'keterangan', 'nota_src'];
      fieldsAttr.forEach((key) => {
        const val = btn.getAttribute(`data-${key}`);
        if (val === null) return;
        const el = dlg.querySelector(`[data-field="${key}"]`);
        if (!el) return;
        if (el.tagName === 'IMG') el.src = val;
        else el.value = val;
      });

      dlg.showModal();
    });
  });

  document.querySelectorAll('dialog [data-dialog-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dlg = btn.closest('dialog');
      if (dlg) dlg.close();
      if (lastTrigger) lastTrigger.focus();
    });
  });

  document.querySelectorAll('dialog').forEach((dlg) => {
    dlg.addEventListener('close', () => {
      if (lastTrigger) lastTrigger.focus();
    });
  });

  document.querySelectorAll('[data-confirm]').forEach((form) => {
    form.addEventListener('submit', (e) => {
      const msg = form.getAttribute('data-confirm') || 'Lanjutkan aksi ini?';
      if (!window.confirm(msg)) e.preventDefault();
    });
  });
})();
