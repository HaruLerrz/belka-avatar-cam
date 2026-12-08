# Public-only appearance comparison (not adopted)

`run-public.py --execute` uses three existing licensed public QA inputs and one generated grayscale/detail chart, with the same fixed parameters for every source. It never reads a private user image/video or fits face/skin/room targets. `baseline.mjs` evaluates the actual production `CcdSensor` source in Node. No model, app, device, network or new dependency is used.

The completed evidence is `artifacts/local/appearance-prototype/public-20261206T002256Z/`. Each compared cell is a real640x360 output after the same native720 normalization. Portrait sources use whole-image contain with neutral pillarboxes for this technical comparison only; this is not webcam-framing acceptance. Original public inputs remain unchanged.

B limits luma to480x270 and chroma to160x90 with restrained quantization/noise. C adds a fixed mild contrast response and offline JPEG quality48. These are CPU still-image prototypes, not browser/realtime equivalents. Python/Pillow timings must not be compared as a speed claim against JavaScript. Preview/output temporal integration is not tested here.

Visual finding: B mostly reduces detail; C adds smearing and compression. All retain the source camera projection, arranged pose and broad lighting. Neither is promoted to production or claimed to remove a salon look. Further ISP experiments stopped when the user clarified projection, missing scene space and adjustable framing as the priority. The new shared camera-scene instructions address those at generation time; original-material preservation/reframing belongs to the app workflow.

Primary technical references:
- [libcamera pipeline model](https://github.com/raspberrypi/libcamera/blob/main/src/libcamera/camera.cpp): exposure, correction, gamma, color conversion, crop and scaling are distinct stages.
- [OpenCV filtering](https://docs.opencv.org/4.x/d4/d13/tutorial_py_filtering.html): low-pass filtering removes high-frequency content; it does not reconstruct lighting geometry.
- [Linux V4L compressed formats](https://docs.kernel.org/userspace-api/media/v4l/pixfmt-compressed.html): JPEG/H264 are defined compressed image formats; the prototype does not claim that every webcam uses a specific codec.
- [Edmund Optics FOV](https://www.edmundoptics.com/knowledge-center/application-notes/imaging/understanding-focal-length-and-field-of-view/), [OpenCV projection](https://docs.opencv.org/4.x/d9/d0c/group__calib3d.html): camera position/perspective, field of view and image-plane cropping must be kept distinct. More pixels alone do not supply more scene content.

Comparison presentation only consults awesome-design-md's Vercel neutral palette, Primer layout alignment, and OpenDesign typography hierarchy/color discipline: equal cells, neutral backgrounds and explicit labels. No product visual system is changed. Photography/ISP conclusions use the primary engineering references, not a cinematography skill.

All pictures/results stay ignored and are not shipped. Source licensing/credits are linked in the per-input receipts; the third public composite uses Eva Rinaldi/Eatcha CC BY-SA2.0 with a separate CC0 room and is not a naturalness or clean-plate ground-truth claim. The whole run is capped at25MB; actual output was15,012,479B.
