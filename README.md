# Mera Kapda

A walkable boutique for a desktop or mobile-sized browser, with an editable Blender scene and a photo-to-3D garment studio. The project runs locally. Room materials, fonts, the 3D engine and garment processing are included.

## Open the boutique

On Windows, extract the project folder and double-click **Start Mera Kapda.cmd**. It opens the store in your browser with studio access. Keep the launcher window open while using the store. Closing that window stops the server. If you open a different browser, the launcher shows the local address and studio key.

The runtime needs Python 3.10 or newer, Pillow and a WebGL 2 browser. On another computer, install Pillow with `python -m pip install Pillow`. From the project folder, `python server.py --open` starts the site. On macOS or Linux the Python command may be `python3`. The launcher normally uses port 8765 and picks an available port if needed.

## Explore

- Drag the cutaway to orbit. Scroll or use the zoom buttons to inspect the room.
- Choose **Enter the boutique** to walk. W and S move forward and back. A and D step sideways. Drag to look around. The arrow keys move and turn, and the on-screen buttons support touch.
- Tap an open spot on the floor or mini-map to walk there automatically. The route goes around the racks. Choose **Stop walking** or press a movement key to take control.
- Uploaded clothes hang facing the aisle. Select a **+** marker to inspect a piece. On a browser without WebGL 2, you can switch between the Blender cutaway and the interior render.
- Choose a department to jump to its display. **Collection** shows uploaded products. Select one to rotate its model, compare it with the original photo or visit its display.
- **Floor plan & reference** opens the side-by-side comparison and the original drawing. **Show the matching angle in 3D** restores the front cutaway.

## Add a garment

1. Open **Garment studio** and choose or drop a front-facing photo of one item. JPEG, PNG and WebP are supported up to 8 MB. A transparent background or plain, contrasting backdrop gives the cleanest outline.
2. The studio fills in the name from the filename. Leave **Detect automatically** selected or choose the category yourself. Choose **Create & place garment**.
3. The studio isolates the outline, builds a closed mesh, applies the photo to the front and assigns the first free position in the category. The product replaces a sample on that display. **View 3D** opens the model. **Manage** lets you move it, download its GLB or remove it.

There are six upload positions each for tops, bottoms and dresses, plus four for accessories. If a category fills up, the studio keeps its existing products and asks you to free a place. The catalogue and uploaded models persist in `data/catalog.sqlite3`. To back them up, close all store launchers and copy the entire `data` folder.

The converter estimates thickness, folds and the unseen reverse. Automatic assignment uses recognised product names and silhouette proportions. A worn garment, layered outfit or busy background can produce a poor outline. The shop fixtures and sample clothing are authored scenery. The catalogue starts empty.

## Blender and reference

- **design/Mera Kapda - updated.blend** is the revised furnished-room snapshot, saved in Blender 5.2 with packed textures. The entrance faces negative Y in Blender. The Outliner groups the fixture assemblies. The ceiling collection can be enabled for interior views. **design/Mera Kapda.blend** preserves the earlier locally saved scene.
- **design/Boutique cutaway.jpg** and **design/Boutique interior.jpg** show the cutaway and the view from inside the entrance.
- **design/Reference and layout.png** compares the supplied image, modeled cutaway and measured plan.

The 13.70 × 5.98 m interior footprint comes from the supplied drawing. The rear-left checkout, two rear-right fitting rooms, glass entrance, perimeter rails and three central displays follow the visible arrangement. The source illustration and its schematic differ in fixture proportions. The model follows the illustration for those proportions. A 3.05 m ceiling, hidden faces, textile backs and material responses are estimates. The sign carries the requested Mera Kapda name.

The browser constructs the room from `public/room.js` and loads the persistent garment catalogue from the local server. A newly uploaded garment appears in the website. Its downloadable GLB can also be imported into Blender. The packaged .blend is a separate editable snapshot.

Three.js is distributed under its included MIT license. Font licenses are in `public/fonts`.
