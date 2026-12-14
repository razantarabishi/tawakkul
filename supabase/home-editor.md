# Home editor activation

The editor is available at `/admin/storefront-content/home`, under **Storefront Content → Home**.

Apply `migrations/20261214134112_admin_home_editor.sql` to the Tawakkul database after reviewing it. It depends on the existing Home editorial tables and the trusted manager authorization introduced by the product-management migration. Installation creates manager RPCs; it does not change existing content, publication, RLS policies, table grants or storage policies.

After applying the migration, open the editor as a manager. Existing text appears as placeholders, while images load immediately. **Load saved text** fills the text fields without overwriting fields you have already edited. Unchanged saved text is preserved when saving without loading it. Use the English/Arabic tabs to edit copy, the existing image uploader for photos, and the featured-content search to select real catalog records. Each of the ten existing customer layouts can appear once. Sections, media, annotations, activity items and featured selections can be hidden or removed; applicable lists can be reordered.

**Publish** saves both languages atomically and publishes the homepage. **Save as draft** saves both languages and hides the homepage until the next publish. There is no separate parallel draft version. Images, layout order and publication are shared across languages. Hidden records remain editable. Removing a section also removes its related featured selections when saved. Product and collection publication rules still apply independently.

Concurrent edits are rejected using a document version. On a conflict, unsaved edits remain in the form. Compare against the latest editor in another tab before reloading. Navigation and browser-close guards protect unsaved work and uploads.

The public customer page continues to use the existing `get_home_page` RPC. The new admin RPCs are `get_admin_home`, `save_admin_home` and `search_admin_home_choices`. They require a signed-in manager verified by the existing backend role helper. The public wrappers use invoker security, and privileged implementations remain in `tawakkul_private` with an empty search path.

Hosted activation and live authorization checks must be completed against Tawakkul's own project. The connected Supabase account used during implementation did not include that project.
