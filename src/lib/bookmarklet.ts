/** Builds the draggable bookmarklet with this app's origin baked in. */
export function bookmarkletSource(origin: string): string {
	const base = origin.replace(/\/+$/, '');
	const saveUrl = `${base}/save?url=`;
	const features = 'width=460,height=420,menubar=no,toolbar=no,location=no,status=no,resizable=yes';

	return (
		'javascript:(()=>{' +
		`window.open(${JSON.stringify(saveUrl)}+encodeURIComponent(location.href),'reader-save',${JSON.stringify(features)});` +
		'})()'
	);
}
