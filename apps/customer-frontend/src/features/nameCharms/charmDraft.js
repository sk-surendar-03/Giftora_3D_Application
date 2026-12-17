// Draft storage for the Initial & Name Charms page. It uses its own storage
// slot, so a charm in progress never shows up in (or is cleared by) the Name
// Keychain page, and the other way round. Same behaviour as designDraft.js.

import { saveProductDraft, loadProductDraft, deleteProductDraft } from '../customizerDraft/draftManager.js'

export const CHARM_DRAFT_TYPE = 'name-charms'
export const CHARM_PAGE_PATH = '/customise/name-charms'

export function saveCharmDraft(choices) {
  saveProductDraft(CHARM_DRAFT_TYPE, choices)
}

/** The saved choices, or null when there is none or it has expired. */
export function loadCharmDraft() {
  return loadProductDraft(CHARM_DRAFT_TYPE)?.data || null
}

export function clearCharmDraft() {
  deleteProductDraft(CHARM_DRAFT_TYPE)
}
