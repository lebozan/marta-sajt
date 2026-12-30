# Local dress previews

## Deployment

Use Node.js 22.12+ or 24 with PostgreSQL and the existing admin password.
Run `npm ci` with optional dependencies enabled for Sharp, then `npm run db:push`
against the intended database before starting the updated app with `npm start`.
The schema adds a DressModel table. Existing model URLs remain usable.
Finish any pending Meshy jobs before switching versions. This version no longer polls
or resumes those jobs. Run `node --test` for the generator tests.

## Making a preview

1. Open **Admin → Edit → 3D Model** for a saved product.
2. Choose a front photo. Add a straight back view for the rear texture and a side
   view to estimate depth. Use matching poses and camera heights.
3. Choose **From device** for direct uploads to the app server. Those files are
   processed in memory. The resulting GLB embeds the front and rear textures, so
   only use photos that can be shared with shoppers. Saved photos are read by
   the browser from their existing host, which must allow cross-origin access.
   Regular catalog uploads still use Cloudinary.
4. Generate and rotate the draft. Download the GLB or publish it to enable
   **View in 3D**. A new draft leaves the published version available until
   you publish again. Download any draft you want to keep before regenerating.

Use JPEG, WebP or PNG, up to 12 MiB and 32 megapixels per view. Leave a margin
around the entire dress. For light fabrics or difficult backgrounds use a
transparent PNG cutout. Avoid models, hangers, strong shadows and props.

The generator fits elliptical cross sections to the largest connected silhouette.
Without a side view, depth is estimated from width. Without a back view, the front
texture repeats on the back. The mesh has normalized height and open ends.
Separate sleeves, deep folds, trains, asymmetric cuts and sheer fabric can look
inaccurate. Use the preview for visual reference only. It cannot predict fit.
