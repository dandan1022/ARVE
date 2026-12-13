/* ARVE Philippines delivery address picker. Data: PSA PSGC 2026-Q3, CC BY 4.0. */
(function () {
  'use strict';
  const scriptUrl = document.currentScript.src;
  const dataRoot = new URL('../data/ph-addresses/', scriptUrl).href;
  const datasetVersion = '2026-Q3';
  const requests = new Map();
  const NONE = '__no_province__';
  const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
  const location = value => ({code: value.code, name: value.name});

  function request(file) {
    if (!requests.has(file)) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      const pending = fetch(dataRoot + file + '?v=' + datasetVersion, {
        signal: controller.signal, credentials: 'omit', mode: 'cors', cache: 'force-cache'
      }).then(response => {
        if (!response.ok) throw new Error('Address list unavailable');
        return response.json();
      }).then(data => {
        if (data.version !== datasetVersion) throw new Error('Address list needs a refresh');
        return data;
      }).catch(error => {
        requests.delete(file);
        throw error;
      }).finally(() => clearTimeout(timeout));
      requests.set(file, pending);
    }
    return requests.get(file);
  }

  function options(select, rows, placeholder, label) {
    select.replaceChildren(new Option(placeholder, ''));
    rows.forEach(row => select.add(new Option(label ? label(row) : row.name, row.code)));
    select.value = '';
    select.disabled = rows.length === 0;
  }

  function format(details) {
    return [details.street, details.subdivision, details.barangay.name,
      details.city.name, details.province && details.province.name,
      details.region.name, details.postalCode, 'Philippines'].filter(Boolean).join(', ');
  }

  class AddressPicker {
    constructor(root, settings) {
      this.root = root;
      this.section = settings.section;
      this.selectionVersion = 0;
      this.prefillVersion = 0;
      this.data = null;
      this.saved = null;
      this.useSaved = false;
      this.root.classList.add('arve-address');
      this.root.innerHTML = `
        <div class="address-saved" hidden>
          <span class="address-saved-title">Saved delivery address</span>
          <p class="address-saved-text"></p>
          <button type="button" class="address-action address-change">Change address</button>
          <button type="button" class="address-action address-cancel" hidden>Use saved address</button>
        </div>
        <fieldset>
          <legend>Delivery address</legend>
          <p class="address-help">Choose your area, then add your house number and street. Delivery is available within the Philippines.</p>
          <div class="address-grid">
            <label>Country<select data-field="country" name="country"><option value="PH">Philippines</option></select></label>
            <label>Region<select data-field="region" name="region" required disabled><option value="">Loading regions…</option></select></label>
            <label class="address-province">Province <span class="optional">(optional filter)</span><select data-field="province" name="province" disabled><option value="">Choose a region first</option></select></label>
            <label>City / Municipality<select data-field="city" name="city" required disabled><option value="">Choose a region first</option></select></label>
            <label class="address-wide">Barangay<select data-field="barangay" name="barangay" required disabled><option value="">Choose a city / municipality first</option></select></label>
            <label class="address-wide">House / Unit number and street<input data-field="street" name="street" type="text" maxlength="160" required placeholder="e.g. Unit 2, 123 Mabini Street"></label>
            <label class="address-wide">Subdivision / Village / Building <span class="optional">(optional)</span><input data-field="subdivision" name="subdivision" type="text" maxlength="100" placeholder="e.g. Rosewood Village, Building A"></label>
            <label>Postal / ZIP code <span class="optional">(optional)</span><input data-field="postalCode" name="postalCode" type="text" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" placeholder="4-digit ZIP code"></label>
          </div>
        </fieldset>
        <p class="address-status" role="status" aria-live="polite"></p>
        <button type="button" class="address-action address-retry" hidden>Retry loading address options</button>
        <div class="address-preview" hidden><span class="address-preview-title">Delivery address preview</span><output class="address-preview-text"></output></div>
        <p class="address-source">Location names: <a href="https://psa.gov.ph/classification/psgc" target="_blank" rel="noopener">PSA PSGC</a> · Sep 2026 · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a></p>`;
      this.fields = {};
      root.querySelectorAll('[data-field]').forEach(field => {
        this.fields[field.dataset.field] = field;
        field.id = this.section + '-' + field.dataset.field;
        field.name = this.section + '-' + field.dataset.field;
        field.autocomplete = 'off';
      });
      const prefix = 'section-' + this.section + ' shipping ';
      this.fields.country.autocomplete = prefix + 'country';
      this.fields.street.autocomplete = prefix + 'address-line1';
      this.fields.subdivision.autocomplete = prefix + 'address-line2';
      this.fields.postalCode.autocomplete = prefix + 'postal-code';
      this.fieldset = root.querySelector('fieldset');
      this.statusNode = root.querySelector('.address-status');
      this.retryButton = root.querySelector('.address-retry');
      this.provinceRow = root.querySelector('.address-province');
      this.savedCard = root.querySelector('.address-saved');
      this.changeButton = root.querySelector('.address-change');
      this.cancelButton = root.querySelector('.address-cancel');
      this.preview = root.querySelector('.address-preview');
      root.addEventListener('input', () => { this.prefillVersion++; this.updatePreview(); });
      this.fields.region.addEventListener('change', () => { this.prefillVersion++; this.loadRegion(); });
      this.fields.province.addEventListener('change', () => { this.prefillVersion++; this.fillCities(); });
      this.fields.city.addEventListener('change', () => { this.prefillVersion++; this.fillBarangays(); });
      this.fields.barangay.addEventListener('change', () => this.updatePreview());
      this.retryButton.addEventListener('click', () => {
        if (!this.index) this.ready = this.loadIndex();
        else this.loadRegion();
      });
      this.changeButton.addEventListener('click', () => this.editSaved());
      this.cancelButton.addEventListener('click', () => this.showSaved());
      this.ready = this.loadIndex();
    }

    message(text, error) {
      this.statusNode.textContent = text;
      this.statusNode.classList.toggle('is-error', !!error);
    }

    async loadIndex() {
      this.retryButton.hidden = true;
      this.message('Loading address options…');
      this.fields.region.disabled = true;
      try {
        const data = await request('regions.json');
        if (!Array.isArray(data.regions) || !data.regions.length) throw new Error('No regions');
        this.index = data;
        options(this.fields.region, data.regions, 'Select region');
        this.message('');
        return true;
      } catch (error) {
        this.message('Could not load address options. Check your connection and try again.', true);
        this.retryButton.hidden = false;
        return false;
      }
    }

    clearArea() {
      this.data = null;
      options(this.fields.province, [], 'Choose a region first');
      options(this.fields.city, [], 'Choose a region first');
      options(this.fields.barangay, [], 'Choose a city / municipality first');
      this.provinceRow.hidden = false;
      this.preview.hidden = true;
    }

    async loadRegion() {
      const code = this.fields.region.value;
      const revision = ++this.selectionVersion;
      this.clearArea();
      this.retryButton.hidden = true;
      if (!code) { this.message(''); return false; }
      this.message('Loading cities and barangays…');
      try {
        if (!this.index.regions.some(region => region.code === code)) throw new Error('Invalid region');
        const data = await request(code + '.json');
        if (revision !== this.selectionVersion) return false;
        if (data.region.code !== code || !Array.isArray(data.cities) || !data.cities.length) throw new Error('No cities');
        this.data = data;
        this.provinceRow.hidden = data.provinces.length === 0;
        options(this.fields.province, data.provinces, 'All provinces / cities');
        if (data.provinces.length && data.cities.some(city => !city.provinceCode)) {
          this.fields.province.add(new Option('No province / independent cities', NONE));
        }
        this.fillCities();
        this.message('');
        return true;
      } catch (error) {
        if (revision !== this.selectionVersion) return false;
        this.message('Could not load this region. Check your connection and try again.', true);
        this.retryButton.hidden = false;
        return false;
      }
    }

    fillCities(selected) {
      if (!this.data) return;
      const province = this.fields.province.value;
      const rows = this.data.cities.filter(city => !province || (province === NONE ? !city.provinceCode : city.provinceCode === province));
      const counts = new Map();
      rows.forEach(city => counts.set(city.name, (counts.get(city.name) || 0) + 1));
      options(this.fields.city, rows, 'Select city / municipality', city => {
        const parent = this.data.provinces.find(item => item.code === city.provinceCode);
        return city.name + (counts.get(city.name) > 1 && parent ? ' (' + parent.name + ')' : '');
      });
      if (selected) this.fields.city.value = selected;
      options(this.fields.barangay, [], 'Choose a city / municipality first');
      this.updatePreview();
    }

    fillBarangays() {
      const city = this.data && this.data.cities.find(item => item.code === this.fields.city.value);
      if (!city) { options(this.fields.barangay, [], 'Choose a city / municipality first'); this.updatePreview(); return; }
      if (!this.provinceRow.hidden) {
        this.fields.province.value = city.provinceCode || NONE;
        this.fillCities(city.code);
      }
      options(this.fields.barangay, city.barangays, 'Select barangay', row => row.name + (row.subMunicipalityName ? ' · ' + row.subMunicipalityName : ''));
      this.updatePreview();
    }

    details() {
      if (!this.data || this.data.region.code !== this.fields.region.value) return null;
      const city = this.data.cities.find(item => item.code === this.fields.city.value);
      const barangay = city && city.barangays.find(item => item.code === this.fields.barangay.value);
      if (!city || !barangay) return null;
      const province = this.data.provinces.find(item => item.code === city.provinceCode);
      return {version: 1, countryCode: 'PH', country: 'Philippines',
        region: location(this.data.region), province: province ? location(province) : null,
        city: location(city), barangay: location(barangay),
        street: clean(this.fields.street.value), subdivision: clean(this.fields.subdivision.value),
        postalCode: clean(this.fields.postalCode.value)};
    }

    updatePreview() {
      this.fields.street.setCustomValidity('');
      const details = this.details();
      this.preview.hidden = this.useSaved || !details || !details.street;
      if (!this.preview.hidden) this.preview.querySelector('output').textContent = format(details);
    }

    validate() {
      if (this.useSaved && this.saved) return this.saved.address.length >= 12;
      if (!this.index || (this.fields.region.value && !this.data)) {
        this.message('Wait for the address options to load, or use Retry if loading failed.', true);
        return false;
      }
      for (const name of ['region', 'city', 'barangay', 'street', 'subdivision', 'postalCode']) {
        const field = this.fields[name];
        if (field.disabled || !field.reportValidity()) {
          this.message('Please complete your region, city, barangay, and street address.', true);
          return false;
        }
      }
      const details = this.details();
      if (!details || !details.street) {
        this.fields.street.setCustomValidity('Enter your house number and street.');
        this.fields.street.reportValidity();
        return false;
      }
      if (format(details).length > 500) {
        this.message('Please shorten the house / street or subdivision details. The complete address can contain up to 500 characters.', true);
        return false;
      }
      this.message('');
      return true;
    }

    getValue() {
      if (this.useSaved && this.saved) return {address: this.saved.address, addressDetails: this.saved.addressDetails};
      const details = this.details();
      return details ? {address: format(details), addressDetails: details} : null;
    }

    resetFields() {
      this.selectionVersion++;
      this.prefillVersion++;
      this.fields.region.value = '';
      this.clearArea();
      ['street', 'subdivision', 'postalCode'].forEach(name => { this.fields[name].value = ''; });
      this.fields.street.setCustomValidity('');
    }

    setSaved(delivery) {
      this.resetFields();
      this.saved = delivery && clean(delivery.address).length >= 12 ? {
        address: clean(delivery.address), addressDetails: delivery.addressDetails || null
      } : null;
      if (this.saved) this.showSaved();
      else {
        this.useSaved = false;
        this.savedCard.hidden = true;
        this.fieldset.disabled = false;
        this.fieldset.hidden = false;
      }
    }

    showSaved() {
      this.selectionVersion++;
      this.prefillVersion++;
      this.useSaved = true;
      this.savedCard.hidden = false;
      this.savedCard.querySelector('.address-saved-text').textContent = this.saved.address;
      this.changeButton.hidden = false;
      this.cancelButton.hidden = true;
      this.fieldset.hidden = true;
      this.fieldset.disabled = true;
      this.preview.hidden = true;
      this.retryButton.hidden = true;
      this.message('');
    }

    async editSaved() {
      this.resetFields();
      const revision = ++this.prefillVersion;
      this.useSaved = false;
      this.fieldset.hidden = false;
      this.fieldset.disabled = false;
      this.changeButton.hidden = true;
      this.cancelButton.hidden = false;
      const details = this.saved.addressDetails;
      const ready = await this.ready;
      if (revision !== this.prefillVersion) return;
      if (!ready) { this.retryButton.hidden = false; return; }
      if (!details) {
        this.message('Choose your area below, using your saved address above as a guide.');
        this.fields.region.focus();
        return;
      }
      this.fields.street.value = details.street || '';
      this.fields.subdivision.value = details.subdivision || '';
      this.fields.postalCode.value = details.postalCode || '';
      this.fields.region.value = details.region && details.region.code || '';
      if (!this.fields.region.value) { this.message('Select your current region to update your saved address.'); return; }
      const loaded = await this.loadRegion();
      if (revision !== this.prefillVersion || !loaded) return;
      this.fields.city.value = details.city && details.city.code || '';
      this.fillBarangays();
      this.fields.barangay.value = details.barangay && details.barangay.code || '';
      this.updatePreview();
      if (!this.details()) this.message('Some saved locations have changed. Please select your current city and barangay.');
    }
  }

  window.ARVEAddressPicker = {create: (root, settings) => new AddressPicker(root, settings)};
}());
