/**
 * Collabora integration javascript
 *
 * @link http://www.egroupware.org
 * @author Nathan Gray
 * @package collabora
 * @copyright (c) 2017-201  Nathan Gray
 */

/*egw:uses
	/filemanager/js/app.js;
 */

import {filemanagerAPP} from "../../filemanager/js/filemanager";
import {EgwApp} from "../../api/js/jsapi/egw_app";
import {et2_createWidget} from "../../api/js/etemplate/et2_core_widget";
import {et2_IInput} from "../../api/js/etemplate/et2_core_interfaces";
import {Et2Dialog} from "../../api/js/etemplate/Et2Dialog/Et2Dialog";
import {formatDate} from "../../api/js/etemplate/Et2Date/Et2Date";
import {loadWebComponent} from "../../api/js/etemplate/Et2Widget/Et2Widget";
import type {Et2VfsSelectDialog} from "../../api/js/etemplate/Et2Vfs/Et2VfsSelectDialog";
// egw/app are ambient globals (declare global {} in egw_global.d.ts, unconditionally included
// via tsconfig's "**/*.d.ts") - no import needed or possible.

/**
 * UI for filemanager in collabora
 */
class collaboraFilemanagerAPP extends filemanagerAPP
{

	discovery: {};

	/**
	 * Constructor
	 *
	 * @memberOf app.filemanager
	 */
	constructor()
	{
		super();
	}

	/**
	 * This function is called when the etemplate2 object is loaded
	 * and ready.  If you must store a reference to the et2 object,
	 * make sure to clean it up in destroy().
	 *
	 * @param et2 etemplate2 Newly ready object
	 * @param {string} name template name
	 */
	et2_ready(et2,name)
	{
		// call parent
		super.et2_ready(et2, name);
	}

	/**
	 * Open a file in collabora
	 * @param {egwAction} action
	 * @param {egwActionObject[]} selected
	 */
	open(action, selected)
	{
		let data = egw.dataGetUIDdata(selected[0].id);
		let is_collabora = this.et2.getArrayMgr('content').getEntry('is_collabora');
		let dblclick_action = egw.preference('document_doubleclick_action', 'filemanager');
		let mime = data && data.data && data.data.mime ? data.data.mime : '';

		// Check to see if it's something we can handle
		if(is_collabora && this.egw.isCollaborable(mime) &&
			(!dblclick_action || dblclick_action == 'collabora'))
		{
			// Open the editor in a new window, still under our control
			window.open(egw.link('/index.php', {
				'menuaction': 'collabora.EGroupware\\collabora\\Ui.editor',
				'path': data.data.path,
				'cd': 'no'	// needed to not reload framework in sharing
			}));
		}
		else
		{
			return super.open(action, selected);
		}
	}

	/**
	 * Check to see if the file is editable
	 *
	 * @param {egwAction} _egwAction
	 * @param {egwActionObject[]} _senders
	 * @returns {boolean} returns true if is editable otherwise false
	 */
	isEditable(_egwAction, _senders)
	{
		let data = egw.dataGetUIDdata(_senders[0].id);
		let mime = data && data.data && data.data.mime ? data.data.mime : '';
		if(data && mime && this.discovery && this.discovery[mime])
		{
			return this.egw.isEditable(mime);
		}
		else
		{
			return super.isEditable(_egwAction, _senders);
		}
	}

	/**
	 * Check to see if we can make a sharable edit link
	 *
	 * @param {egwAction} _egwAction
	 * @param {egwActionObject[]} _selected
	 * @returns {Boolean}
	 */
	isSharableFile(_egwAction, _selected)
	{
		if(_selected.length !== 1) return false;

		let data = egw.dataGetUIDdata(_selected[0].id);
		let mime = data && data.data && data.data.mime ? data.data.mime : '';
		if(data && mime && this.discovery && this.discovery[mime])
		{
			// Fixing the broken "egw" import above (ambient global, see comment on it) revealed this
			// call was silently missing its required "mime" argument, previously masked by TS treating
			// the whole failed-import "egw" as "any".
			const fe : any = egw.file_editor_prefered_mimes(mime);
			if (fe && fe.mime && !fe.mime[mime]) return false;
			return ['edit'].indexOf(this.discovery[mime].name) !== -1;
		}
		else
		{
			return false;
		}
	}

	/**
	 * Set the list of what the collabora server can handle.
	 *
	 * The list is indexed by mimetype
	 *
	 * @param {Object[]} settings
	 * @param {string} settings[].name The name of the action (edit)
	 * @param {string} settings[].ext File extension
	 * @param {string} settings[].urlsrc URL to edit the file.  It still needs
	 *	a WOPISrc parameter added though.
	 */
	set_discovery(settings)
	{
		this.discovery = settings;
	}

	/**
	 * create a share-link for the given file
	 * @param {object} _action egw actions
	 * @param {object} _selected selected nm row
	 * @returns {Boolean} returns false if not successful
	 */
	share_collabora_link(_action, _selected) : boolean
	{
		// Check to see if it's something we can handle
		if(this.isEditable(_action, _selected))
		{
			let path = this.id2path(_selected[0].id);
			egw.request('EGroupware\\collabora\\Ui::ajax_share_link', [_action.id, path])
				.then(data => this._share_link_callback(data));
			return true;
		}
		return false;
	}

	/**
	 * Use the Collabora conversion API to convert the file to a different format
	 *
	 * We use the same filename.
	 *
	 * @see https://sdk.collaboraonline.com/docs/conversion_api.html
	 *
	 * @param {egwAction} _action
	 * @param {egwActionObject[]} _selected
	 */
	convert_to(_action, _selected)
	{
		let path = this.id2path(_selected[0].id);
		let msg = this.egw.message(this.egw.lang("Converting..."), "info");
		egw.request('EGroupware\\collabora\\Conversion::ajax_convert', [path, _action.id])
			.then(async(data) =>
			{
				// Clear converting message
				(await msg).close();

				this._convert_to_callback.call({app: this, msg: msg}, data);
			});

		return true;
	}

	/**
	 * A file conversion was attempted, give user feedback
	 *
	 * @param data {
	 *	success   : Boolean,
	 *	error_message' : String,
	 *	original_path  : String
	 *	converted_path : String
	 * }
	 */
	// Invoked via .call({app: this, msg: msg}, data) in convert_to() above - "this" is deliberately
	// NOT the class instance, so it needs an explicit "this" parameter type to match.
	_convert_to_callback(this : {app : collaboraFilemanagerAPP, msg : any}, data : { success : Boolean, error_message : String, original_path : String, converted_path : String })
	{
		if(!data || !data.success)
		{
			this.app.egw.message(this.app.egw.lang("Conversion failed") + (data.error_message ? "\n" + data.error_message : ""), "error");
			return;
		}
		let msg = this.app.egw.lang("Converted") + "\n" + data.converted_path;

		this.app.egw.refresh(msg, "filemanager", data.converted_path, "add");
	}

	/**
	 * Mail files action: open compose with already linked files
	 * We're only interested in collabora shares here, the super can handle
	 * the rest
	 *
	 * @param {egwAction} _action
	 * @param {egwActionObject[]} _selected
	 */
	mail(_action, _selected)
	{
		if(_action.id.indexOf('collabora') < 0)
		{
			return super.mail(_action, _selected);
		}
		let path = this.id2path(_selected[0].id);
		egw.request('EGroupware\\collabora\\Ui::ajax_share_link', [_action.id, path])
			.then(data => this._mail_link_callback(data));
		return true;
	}

	/**
	 * Callback with the share link to append to an email
	 *
	 * @param {Object} _data
	 * @param {String} _data.share_link Link to the share
	 * @param {String} _data.title Title for the link
	 * @param {String} [_data.msg] Error message
	 */
	_mail_link_callback(_data) {
		if (_data.msg || !_data.share_link) window.egw_refresh(_data.msg, this.appname);

		const linkHtml = '<a href="'+_data.share_link + '">'+_data.title+'</a>';
		let params = {
			'preset[body]': linkHtml,
			'mimeType': 'html'// always open compose in html mode, as attachment links look a lot nicer in html
		};
		let content = {
			mail_htmltext: ['<br />'+linkHtml],
			mail_plaintext: ["\n"+_data.share_link]
		};
		// mail's own compose popup moved from the classic mail_compose.compose postback to a
		// client-side-only mail/compose.php page (doc/ai/projects/mail-compose-jmap-migration.md,
		// Step 10) - the old regex never matched that url, so this always opened a redundant new
		// popup instead of reusing an already-open one (found live 2026-09-08, ralf: "addressbook_ui
		// and collabora app have the same issue" as invoices' own dropped-menuaction bug). Matches
		// filemanager.ts's own identical _mail_link_callback() fix: same regex, same
		// MailApp.composeWithPreset({body, mimeType}) fallback for the "nothing to reuse" case
		// instead of a classic menuaction url.
		//
		// egw.applyFunc() loads the mail app first if this window does not have it yet, as in the
		// editor window: a direct call of app.mail would silently do nothing there.
		return egw.openWithinWindow("mail", "setCompose", content, params, /\/mail\/compose\.php/,
			undefined, () => egw.applyFunc('app.mail.composeWithPreset', [{body: '<br />'+linkHtml, mimeType: 'html'}]));
	}

	/**
	 * Build a dialog to get name and ext of new file
	 *
	 * @param {string} _type = document type of file, document is default
	 *  Types:
	 *		-document
	 *		-spreadsheet
	 *		-presentation
	 *		-mores
	 * @param {string} _openasnew path of file to be opened as new
	 * @param {string} _path path to store the file
	 */
	_dialog_create_new(_type, _openasnew, _path)
	{
		let current_path = _path || this.et2.getWidgetById('path').get_value();
		let extensions = {};
		let type = _type || 'document';
		let ext_default = 'odt';
		let title = _openasnew ? this.egw.lang('Open as new') :
			this.egw.lang('Create new %1', type == 'more'? this.egw.lang('file'): this.egw.lang(type));
		// Make first char uppercase, as some languages (German) put the type first
		title = title.charAt(0).toUpperCase() + title.slice(1);

		//list of extensions that we don't want to offer for create new file
		let exclusive_ext = ['odz', 'odb', 'dif', 'slk', 'dbf', 'oxt'];
		switch (type)
		{
			case 'document':
				extensions = {odt:'(.odt) OpenDocument Text', doc: '(.doc) MS Word 97-2003', docx: '(.docx) MS Word'}; break;
			case 'spreadsheet':
				extensions = {ods:'(.ods) OpenDocument Spreadsheet', xls: '(.xls) MS Excel 97-2003', xlsx: '(.xlsx) MS Excel'};
				ext_default = 'ods';
				break;
			case 'presentation':
				extensions = {odp:'(.odp) OpenDocument Presentation', pptx: '(.pptx) MS PowerPoint'};
				ext_default = 'odp';
				break;
			case 'drawing':
				extensions = {odg:'(.odg) OpenDocument Drawing Document Format', otg:'(.otg) OpenDocument Drawing Template Format', fodg:'(.fodg) OpenDocument Flat XML Drawing Format'};
				ext_default = 'odg';
				break;
			case 'more':
				for(let key in this.discovery)
				{
					if(this.discovery[key].name == 'edit' && exclusive_ext.filter((v) =>
					{
						return (this.discovery[key]['ext'] == v);
					}).length == 0)
					{
						extensions[this.discovery[key]['ext']] = '(.' + this.discovery[key]['ext'] + ') ' + key;
					}
				}
				break;
		}
		let dialog = new Et2Dialog(this.egw);
		dialog.transformAttributes({
			callback: (_button_id, _val) =>
			{
				if(_button_id == 'create' && _val && _val.name != '')
				{
					this._request_createNew({
						name: _val.name,
						openasnew: _openasnew,
						ext: _openasnew ? _openasnew.split('.').pop() : _val.extension,
						dir: current_path
					});
				}
			},
			title: title,
			buttons: [
				{id: 'create', label: egw.lang('Create'), image: 'new', default: true},
				{id: 'cancel', label: egw.lang('Cancel'), image: 'close'}
			],
			minWidth: 300,
			minHeight: 200,
			value: {content: {extension: ext_default, openasnew: _openasnew}, 'sel_options': {extension: extensions}},
			template: egw.webserverUrl + '/collabora/templates/default/new.xet?1',
			resizable: false
		});
		document.body.appendChild(dialog);
	}

	/**
	 * Method to request create new file or open as new file
	 * @param {object} data
	 *	data: {
	 *		name: //filename
	 *		ext: //file extension
	 *		dir: //directory
	 *		openasnew: //path of the file to be opened as new
	 *	}
	 */
	_request_createNew(data)
	{
		egw.request('EGroupware\\collabora\\Ui::ajax_createNew', [data.ext, data.dir, data.name, data.openasnew]).then((_data) =>
		{
			if (_data.path)
			{
				egw.refresh('', 'filemanager');
				window.open(egw.link('/index.php', {
					menuaction: 'collabora.EGroupware\\collabora\\Ui.editor',
					path: _data.path,
					cd: 'no' // needed to not reload framework in sharing
				}));
			}
			egw.message(_data.message);
		});
	}

	/**
	 * Method to create a new document
	 *
	 * @param {object} _action either action or node
	 * @param {object} _nm nm widget
	 *
	 * @return {boolean} returns true
	 *
	 * @TODO Implementing of create new type of the file for collabora
	 */
	create_new(_action, _nm) {
		let is_collabora = this.et2.getArrayMgr('content').getEntry('is_collabora');
		let new_widget = this.et2.getWidgetById('new');
		let type = (typeof new_widget != 'undefined' && _action['type'] != 'popup') ? new_widget.value : _action.id;
		if (is_collabora)
		{
			let id = new_widget[0] && new_widget[0].id ? new_widget[0].id : null;
			let elem = id ? egw.dataGetUIDdata(id) : null;
			let data;
			if (_action.id == 'openasnew')
			{
				data = egw.dataGetUIDdata(new_widget[0].id);
			}
			let path = id ?	id.split('filemanager::')[1]: this.et2.getWidgetById('path').get_value();
			if (elem && elem.data && !elem.data.is_dir) path = this.dirname(path);

			this._dialog_create_new(type, data? data.data.path: undefined, path);
		}
		else
		{
			return super.create_new(_action, new_widget);
		}
		return true;
	}
}
app.classes.filemanager = collaboraFilemanagerAPP;

/**
 * Re-point an app.filemanager created before this file loaded: we are only pulled in for
 * filemanager.index, but etemplate2.load() instantiates app.filemanager for ANY filemanager
 * template (home's favorite portlet) and never re-creates an existing one - leaving it without
 * set_discovery()/isSharableFile(), so the Collabora actions silently drop out of the menu.
 * Swapping the prototype keeps loaded etemplates and registered actions working.
 */
if(typeof app.filemanager === "object" && app.filemanager !== null &&
	!(app.filemanager instanceof collaboraFilemanagerAPP))
{
	Object.setPrototypeOf(app.filemanager, collaboraFilemanagerAPP.prototype);
}

/**
* UI for collabora stuff
*
* @augments AppJS
*/
class collaboraAPP extends EgwApp
{

	// Handy reference to iframe
	private editor_iframe : HTMLIFrameElement = null;

	// Flag for if we've customized & bound the editor
	private loaded : boolean = false;

	// Mime types supported for export/save as the openned file
	private export_formats : object = {};
	// Path sent to the editor by Save As, until the editor has switched to that file.  It never does
	// for an export (eg. PDF or EPUB), the open document stays the one we started with.
	private pending_save_as_path : string | null = null;
	// The editor tells us the name of the document it loads
	private editor_reports_doc_name : boolean = false;
	private load: boolean;

	/**
	 * Constructor
	 */
	constructor()
	{
		super("collabora");

		// Filemanager has some handy utilites, but we need to be careful what
		// we use, since it's not actually available
		if(typeof app.filemanager === 'undefined')
		{
			app.filemanager = new app.classes.filemanager;
		}
	}

	/**
	 * This function is called when the etemplate2 object is loaded
	 * and ready.  If you must store a reference to the et2 object,
	 * make sure to clean it up in destroy().
	 *
	 * @param et2 etemplate2 Newly ready object
	 * @param {string} name template name
	 */
	et2_ready(et2,name)
	{
		// call parent
		super.et2_ready(et2, name);
		if(name === 'collabora.editor')
		{
				this.init_editor();
		}
	}

	/**
	 * Override the default to use the file name as title
	 */
	getWindowTitle()
	{
		return egw.config('site_title','phpgwapi') + '[' +
			this.et2.getArrayMgr('content').getEntry('path', true) +
			']';
	}

	/**
	 * Initialize editor and post the form that starts it
	 *
	 * @see https://wopi.readthedocs.io/en/latest/hostpage.html
	 * @param {Object} values
	 */
	init_editor(values?)
	{
		// We allow additional calls and reset, since we're replacing the editor
		this.loaded = false;

		if(typeof values == 'undefined')
		{
			values = this.et2.getArrayMgr('content').data || {};
		}
		values.url += '&user=' + (this.egw.user('account_lid') ?? 'anonymous');
		values.url += '&lang=' + (this.egw.preference('lang') ?? 'en');
		values.url += '&title=' + encodeURIComponent(values.filename);
		const form_html = document.createElement('form');
		form_html.id = "form";
		form_html.name = "form";
		form_html.target = "loleafletframe";
		form_html.action = values.url;
		form_html.method = "post";

		const access_token = document.createElement('input');
		access_token.name = "access_token";
		access_token.value = values.token;
		access_token.type = "hidden";
		form_html.appendChild(access_token);

		// Tabbed is only the default, the user's own choice in Collabora's interface settings wins
		const ui_defaults = document.createElement('input');
		ui_defaults.name = "ui_defaults";
		ui_defaults.value = "UIMode=notebookbar";
		ui_defaults.type = "hidden";
		form_html.appendChild(ui_defaults);

		document.body.append(form_html);

		const frameholder = document.querySelector('.editor_frame');
		frameholder.querySelectorAll('iframe').forEach(el => el.remove());
		frameholder.insertAdjacentHTML('beforeend',
			'<iframe id="loleafletframe" name= "loleafletframe" allow="fullscreen; clipboard-read *; clipboard-write *" style="height:100%;position:absolute;"/>');

		// Listen for messages
		window.addEventListener('message', (e) =>
		{
			this._handle_messages(e);
		});

		this.editor_iframe = <HTMLIFrameElement>document.getElementById('loleafletframe');
		// (previously bound 'load' on a freshly re-parsed, detached copy of the iframe HTML string,
		// not the real element already in the DOM above - that copy's 'load' event could never fire)
		this.editor_iframe.addEventListener('load', () =>
		{
			// Tell the iframe that we are ready now
			this.WOPIPostMessage('Host_PostmessageReady', {});
		});

		(<HTMLFormElement>document.getElementById('form')).submit();
	}

	/**
	 * Initialize the settings and post the form that starts it
	 * @see https://sdk.collaboraonline.com/docs/advanced_integration.html?highlight=browser#setup-settings-iframe
	 */
	init_settings_iframe(iframe, values)
	{
		values = values ?? (iframe.closest("et2-template").getRoot().getArrayMgr("content").data.newsettings || {});
		if(!values.token)
		{
			return;
		}
		let form_html = Object.assign(document.createElement('form'), {
			id: "form",
			name: "form",
			target: iframe.name,
			action: values.collabora_settings_iframe,
			method: "post",
		});
		form_html.append(Object.assign(document.createElement('input'), {
			name: "wopi_setting_base_url",
			value: values.wopi_url,
			type: "hidden"
		}));
		form_html.append(Object.assign(document.createElement('input'), {
			name: "iframe_type",
			value: values.iframe_type || "admin",
			type: "hidden"
		}));
		form_html.append(Object.assign(document.createElement('input'), {
			name: "access_token",
			value: values.token,
			type: "hidden"
		}));
		form_html.append(Object.assign(document.createElement('input'), {
			type: "hidden",
			name: "ui_theme",
			value: document.body.parentElement.dataset?.darkmode == '1' ? 'dark' : 'light'
		}));
		/* If we need to override CSS
		// https://sdk.collaboraonline.com/docs/advanced_integration.html#theming-settings-iframe
		form_html.append(Object.assign(document.createElement('input'), {
			type: "hidden",
			name: "css_variables",
			value: "--co-settings-btn-primary: #0b87e7;" +
				"--co-settings-btn-primary-text: #fff; --co-settings-btn-light: #83beec;" +
				"--co-settings-btn-light-text: #0e242f; --co-settings-border: #b6b6b6;" +
				"--co--settings-border-contrast: #cecece; --co-settings-text: #fff;" +
				"--co-settings-text-maxcontrast: #f1f1f1; --co-settings-background: #F8F9FA;" +
				"--co-settings-background-hover: #e8e8e8;"
		}))
		*/
		jQuery('body').append(form_html);
		(<HTMLFormElement>document.getElementById('form')).submit();
		form_html.remove();

		this._save_settings_iframe_with_dialog(iframe, values.collabora_settings_iframe, values.iframe_type || "admin");
	}

	/**
	 * Make the Save and Apply buttons of the surrounding dialog also save Collabora's settings
	 *
	 * Collabora's settings page has a save button in each of its sections, and whatever was changed without
	 * using them is lost when the dialog is saved.  The dialog is submitted once Collabora has saved, or after
	 * a few seconds if it does not finish.
	 *
	 * This needs Collabora on the same origin as EGroupware: its page ignores messages from other origins,
	 * and its buttons are out of reach.  Nothing is changed if it runs on another host.
	 *
	 * @param iframe The iframe showing Collabora's settings page
	 * @param url URL of Collabora's settings page
	 * @param type "user" for the settings of a user, "admin" for the ones shared by all users
	 */
	_save_settings_iframe_with_dialog(iframe : HTMLIFrameElement, url : string, type : string)
	{
		let origin;
		try
		{
			origin = new URL(url, window.location.href).origin;
		}
		catch(e)
		{
			return;
		}
		if(origin !== window.location.origin)
		{
			return;
		}
		const template = (<any>(<ShadowRoot>iframe.getRootNode()).host ?? iframe).closest('et2-template');
		const root = template?.getInstanceManager?.()?.widgetContainer;
		// the preferences dialog and the admin app configuration name their buttons differently
		['button[save]', 'button[apply]', 'save', 'apply'].forEach(id =>
		{
			const button = root?.getWidgetById(id);
			if(!button || button.dataset.collaboraSaveAll)
			{
				return;
			}
			button.dataset.collaboraSaveAll = "true";
			let saved = false;
			button.addEventListener('click', (event : MouseEvent) =>
			{
				// second round, Collabora is done: let the button submit the dialog
				if(saved || !iframe.isConnected || !iframe.contentWindow)
				{
					saved = false;
					return;
				}
				event.stopImmediatePropagation();
				event.preventDefault();

				(type === 'user' ? this._save_all_settings(iframe, origin) : this._click_settings_save_buttons(iframe))
					.then(() =>
					{
						saved = true;
						button.click();
					});
			}, {capture: true});
		});
	}

	/**
	 * Ask Collabora's settings page to save all its sections
	 *
	 * The page saves everything when sent a "settings-save-all" message, and answers "settings-save-complete".
	 * It can only do that for the settings of a user.
	 *
	 * @param iframe The iframe showing Collabora's settings page
	 * @param origin Origin of Collabora's settings page
	 * @param wait Milliseconds to wait for Collabora at most
	 * @return Promise resolved when Collabora has saved, or the time is up
	 */
	_save_all_settings(iframe : HTMLIFrameElement, origin : string, wait = 5000) : Promise<void>
	{
		return new Promise(resolve =>
		{
			let timeout;
			const done = (message? : MessageEvent) =>
			{
				if(message)
				{
					if(message.source !== iframe.contentWindow || message.origin !== origin)
					{
						return;
					}
					try
					{
						if(JSON.parse(message.data).MessageId !== 'settings-save-complete')
						{
							return;
						}
					}
					catch(e)
					{
						return;
					}
				}
				window.removeEventListener('message', done);
				window.clearTimeout(timeout);
				resolve();
			};
			window.addEventListener('message', done);
			timeout = window.setTimeout(done, wait);
			iframe.contentWindow.postMessage(JSON.stringify({MessageId: 'settings-save-all'}), origin);
		});
	}

	/**
	 * Click the save button of every section of Collabora's settings page
	 *
	 * Used for the settings shared by all users, where the page can not save all its sections by itself.
	 * A section's save button is disabled while it saves.
	 *
	 * @param iframe The iframe showing Collabora's settings page
	 * @param wait Milliseconds to wait for Collabora at most
	 * @return Promise resolved when no section is saving any more, or the time is up
	 */
	_click_settings_save_buttons(iframe : HTMLIFrameElement, wait = 5000) : Promise<void>
	{
		return new Promise(resolve =>
		{
			let buttons : HTMLButtonElement[] = [];
			try
			{
				buttons = Array.from(iframe.contentDocument.querySelectorAll<HTMLButtonElement>('button[id$="-save-button"]:not([disabled])'));
			}
			catch(e)
			{
				// not our origin after all
			}
			buttons.forEach(button => button.click());

			const started = Date.now();
			const check = () =>
			{
				if(!buttons.some(button => button.disabled) || Date.now() - started >= wait)
				{
					resolve();
					return;
				}
				window.setTimeout(check, 100);
			};
			check();
		});
	}

	/**
	 * Handle messages sent from the editor
	 *
	 * @see https://www.collaboraoffice.com/collabora-online-editor-api-reference/#loleaflet-postmessage-actions
	 *	for allowed actions
	 * @param {Object} e
	 * @param {String} e.MessageId
	 * @param {Object} e.Values Depends on the message, but always an object, if present
	 */
	_handle_messages(e)
	{
		// don't proceed further for none json encoded responses
		if (typeof e.data !='string') return;

		let message = JSON.parse(e.data);

		switch (message.MessageId)
		{
			case "App_LoadingStatus":
				if (message.Values.Status === 'Document_Loaded' && !this.loaded)
				{
					// Tell the iframe that we are ready now
					this.WOPIPostMessage('Host_PostmessageReady', {});

					// Get supported export formats
					this.WOPIPostMessage('Get_Export_Formats');

					// enable FollowUser option by default
					this.WOPIPostMessage('Action_FollowUser');

					this._customize_editor();
					this.load = true;
				}
				// Editors not telling us the document name: a (re)load after Save As is all we get
				if(message.Values.Status === 'Document_Loaded' && !this.editor_reports_doc_name)
				{
					this._save_as_done();
				}
				if (message.Values.Status === 'Frame_Ready')
				{
					// If current app is filemanager, refresh it.  Don't refresh non-visible nm or it will be blank.
					if (window.opener && window.opener.app && window.opener.app.filemanager && window.opener.egw_getAppName() === "filemanager")
					{
						let nm = window.opener.app.filemanager.et2.getWidgetById('nm');
						// try to referesh opener nm list, it helps to keep the list up to date
						// in save as changes.
						if (nm) nm.applyFilters();
					}
				}
				break;

			case "Doc_Title":
				// Sent when the editor loads a document, so also after Save As switched it to the new file
				if(message.Values && message.Values.DocName)
				{
					this.editor_reports_doc_name = true;
					this._save_as_done(message.Values.DocName);
				}
				break;

			case "UI_Close":
				this.on_close();
				break;

			case "rev-history":
				this.show_revision_history();
				break;

			case "Clicked_Button":
			case "UI_SaveAs":
				if(message.Values.Id === 'egwSaveAs' || message.MessageId === 'UI_SaveAs')
				{
					// File > Export As sends the chosen format (eg. "pdf") along, Save As does not
					this.on_save_as(message.MessageId === 'UI_SaveAs' ? message.Values.format : undefined);
				}
				switch(message.Values.Id)
				{
					case  'egwSaveAsMail':
						this.on_save_as_mail();
						break;
					case 'egwPlaceholder':
						this.on_placeholder_click();
						break;
					case 'egwContactPlaceholder':
						this.on_placeholder_snippet_click();
						break;
				}
				break;
			case "UI_InsertGraphic":
				this.insert_image();
				break;
			case "UI_Share":
				this.share();
				break;
			case "Get_Export_Formats_Resp":
				let fe = egw.link_get_registry('filemanager-editor');
				let discovery = (fe && fe["mime"]) ? fe["mime"]: [];
				if (message.Values)
				{
					if(!message.Values.find(t => t.Format == "pdf"))
					{
						// Collabora doesn't admit to PDF, force it in anyway
						message.Values.push({Label: 'PDF', Format: 'pdf'});
					}
					// Formats the editor can write but not open are missing from discovery
					const export_only = {epub: 'application/epub+zip'};
					for(let i in message.Values)
					{
						const format = message.Values[i]['Format'];
						if(export_only[format])
						{
							this.export_formats[export_only[format]] = {ext: format};
						}
						for(let j in discovery)
						{
							if(discovery[j]['ext'] == message.Values[i]['Format'])
							{
								this.export_formats[j] = discovery[j];
							}
						}
					}
				}
				break;
			case "File_Rename":
				this.egw.message(this.egw.lang("File renamed"));
				// Update our value for path, or next time we do something with it (Save as again, email)
				// it will be the original value
				this.et2.getArrayMgr('content').data.path =
					(<collaboraFilemanagerAPP><unknown>app.filemanager).dirname(this.et2.getArrayMgr('content').data.path) + '/' +
					message.Values.NewName;
				break;
		}
	}

	/**
	 * Pass a message into the editor
	 *
	 * @see https://www.collaboraoffice.com/collabora-online-editor-api-reference/#loleaflet-postmessage-actions
	 *	for allowed actions
	 */
	WOPIPostMessage(msgId, values?)
	{
		if(this.editor_iframe)
		{
			let msg = {
				'MessageId': msgId,
				'SendTime': Date.now(),
				'Values': values
			};

			this.editor_iframe.contentWindow.postMessage(JSON.stringify(msg), '*');
		}
	}

	/**
	 * Do our customizations of the editor
	 *
	 * This is where we add buttons and menu actions and such
	 */
	_customize_editor()
	{
		// Tabbed layout, unless the user switched on "Compact layout" in Collabora's interface settings
		const notebookbar = !this.et2.getArrayMgr('content').getEntry('compact_mode');
		const suffix = notebookbar ? '_white' : '';
		let baseUrl = egw.webserverUrl[0] == '/' ?
			window.location.protocol+'//'+window.location.hostname+egw.webserverUrl
			: egw.webserverUrl;

		if (notebookbar)
		{
			this.WOPIPostMessage('Insert_Button', {
				id: 'egwSaveAs',
				imgurl: this.egw.image('save_as'+suffix, 'collabora').replace(egw.webserverUrl, baseUrl),
				hint: this.egw.lang('Save As')
			});
		}
		this.WOPIPostMessage('Insert_Button', {
			id: 'egwSaveAsMail',
			imgurl: this.egw.image('save_as_mail'+suffix, 'collabora').replace(egw.webserverUrl, baseUrl),
			hint: this.egw.lang('Save As Mail')
		});

		this.WOPIPostMessage('Insert_Button', {
			id: 'egwPlaceholder',
			imgurl: this.egw.image('curly_brackets_icon'+suffix, 'collabora').replace(egw.webserverUrl, baseUrl),
			hint: this.egw.lang('Insert placeholder')
		});
		this.WOPIPostMessage('Insert_Button', {
			id: 'egwContactPlaceholder',
			imgurl: this.egw.image('addressbook'+suffix, 'collabora').replace(egw.webserverUrl, baseUrl),
			hint: this.egw.lang('Insert address')
		});
		if (!notebookbar)
		{
			this.WOPIPostMessage('Insert_Button', {
				id: 'egwSaveAs',
				imgurl: this.egw.image('save_as'+suffix, 'collabora').replace(egw.webserverUrl, baseUrl),
				hint: this.egw.lang('Save As')
			});
		}
	}

	/**
	 * Handle Save as mail button
	 */
	on_save_as_mail() {
		let filepath = this.et2.getArrayMgr('content').getEntry('path', true);
		// ticket #125341: collabora/src/Bo.php's own get_token() can store share_path as EITHER
		// the bare VFS path or the "vfs://default"-prefixed one (its own check tests both forms) -
		// filemanager.mail()'s open_mail() always unconditionally prepends "vfs://default" itself,
		// assuming a bare path (the normal row-selection convention, via id2path() stripping only
		// a "filemanager::" row-id prefix, never this url prefix). An already-prefixed path here
		// doubled up into "vfs://defaultvfs://default/...", which Api\Vfs then rejected as "not an
		// absolute path" - same fix as MailCompose.vfsPathFromPreset() (mail/js/compose.ts) already
		// applies for this identical class of bug on its own preset[file] callers.
		filepath = filepath.replace(/^vfs:\/\/default(?=\/)/, '');
		(<collaboraFilemanagerAPP><unknown>app.filemanager).mail({id:"attach"}, [{id:filepath}]);
	}

	/**
	 * Handle close button
	 *
	 * This is just the default, not sure if we need any more
	 */
	on_close()
	{
		// Do not ask if they're sure, it's too late.  Just reset dirty
		this.et2.iterateOver((w) => {w.resetDirty();},this,et2_IInput);
		window.close();
	}

	/**
	 * Handle click on Save As, or on one of the formats of Export As
	 *
	 * @param {string} format file extension of the format to preselect, eg. "pdf" for Export As > PDF.
	 * 	The format of the open file is preselected if it is not given, or not one we can save as.
	 */
	on_save_as(format? : string)
	{
		let filepath = this.et2.getArrayMgr('content').getEntry('path', true);
		let parts = (<collaboraFilemanagerAPP><unknown>app.filemanager).basename(filepath).split('.');
		let ext = parts.pop();
		let filename = parts.join('.');
		if(format && Object.values(this.export_formats).some((f : any) => f.ext == format))
		{
			ext = format;
		}

		// select requested or current mime-type
		let mime_types = [];
		for(let mime in this.export_formats) {
			let type = {value: mime, label: mime /*, icon: this.export_formats[mime].favIconUrl*/};
			if (this.export_formats[mime].ext == ext) {
				mime_types.unshift(type);
			} else {
				mime_types.push(type);
			}
		}

		// create file selector
		let vfs_select = <Et2VfsSelectDialog><unknown>loadWebComponent('et2-vfs-select-dialog', {
			id: 'savefile',
			mode: 'saveas',
			filename: filename,
			path: (<collaboraFilemanagerAPP><unknown>app.filemanager).dirname(filepath).replace(/^(vfs:\/\/default)/, ""),
			buttonLabel: this.egw.lang("Save as"),
			mimeList: mime_types,
			mime: mime_types[0].value ?? ""
		}, this.et2);
		vfs_select.show();

		// Wait until user is done
		vfs_select.getComplete().then(([button, file_paths]) =>
		{
			// Single use
			vfs_select.remove();
			if(!button)
			{
				return;
			}

			let file_path = file_paths[0] ?? false;

			let selectedMime = this.export_formats[<string>vfs_select.mime];
			// only add extension, if not already there
			if(selectedMime && file_path.substr(-selectedMime.ext.length - 1) !== '.' + selectedMime.ext)
			{
				file_path += '.' + selectedMime.ext;
			}
			if(file_path)
			{
				// Our value for path is updated once the editor has switched to the new file, see _save_as_done()
				this.pending_save_as_path = file_path;

				this.WOPIPostMessage('Action_SaveAs', {
					Filename: file_path
				});
			}
		});
	}

	/**
	 * The editor loaded a document: if that is the file of a pending Save As, it is our path from now on
	 *
	 * Without this, the next thing we do with the path (Save As again, mail) would use the original file.
	 * An export never gets here with its file name, as the editor keeps the original document open.
	 *
	 * @param {string} doc_name file name of the loaded document, if the editor told us
	 */
	_save_as_done(doc_name? : string)
	{
		if(!this.pending_save_as_path)
		{
			return;
		}
		const name = (<collaboraFilemanagerAPP><unknown>app.filemanager).basename(this.pending_save_as_path);
		let decoded = doc_name;
		try
		{
			decoded = decodeURIComponent(doc_name ?? '');
		}
		catch(e)
		{
			// a literal % in the name, compare it as it is
		}
		if(typeof doc_name === 'undefined' || doc_name === name || decoded === name)
		{
			this.et2.getArrayMgr('content').data.path = this.pending_save_as_path;
			this.pending_save_as_path = null;
		}
	}

	/**
	 * User wants to insert a merge placeholder.  Open the dialog
	 */
	on_placeholder_click()
	{
		// create placeholder selector
		let selector = et2_createWidget('placeholder-select', {
			id: 'placeholder',
			insert_callback: (text) =>
			{
				this.insert_text(text);
			}
		}, this.et2);
		// Don't know what's going wrong with the parenting, selector fails to get parent which screws up
		// where this.egw() points, which breaks getting the translations from Collabora lang files
		this.et2.addChild(selector);

		(<any>selector).doLoadingFinished();
	}

	/**
	 * User wants to insert a contact from placeholder.  Open the snippet dialog
	 */
	on_placeholder_snippet_click()
	{
		// create placeholder selector
		let selector = et2_createWidget('placeholder-snippet', {
			id: 'snippet',
			insert_callback: (text) =>
			{
				this.insert_text(text);
			}
		}, this.et2);
		// Don't know what's going wrong with the parenting, selector fails to get parent which screws up
		// where this.egw() points, which breaks getting the translations from Collabora lang files
		this.et2.addChild(selector);
		(<any>selector).doLoadingFinished();
	}

	/**
	 * Show the revision history list for the file
	 */
	show_revision_history()
	{
		this.et2.getInstanceManager().DOMContainer.classList.add('revisions');
	}

	/**
	 * Hide the revision history list
	 */
	close_revision_history()
	{
		this.et2.getInstanceManager().DOMContainer.classList.remove('revisions');
	}

	/**
	 * Edit a particular revision of a file, selected from a list
	 */
	edit_revision(event, widget)
	{
		let row = widget.getArrayMgr('content').explodeKey(widget.id).pop()||0;
		let revision = widget.getArrayMgr('content').getEntry(row);
		window.location.href = egw.link('/index.php', {
			'menuaction': 'collabora.EGroupware\\collabora\\Ui.editor',
			'path': revision.path,
			'cd': 'no'	// needed to not reload framework in sharing
		});
		return false;
	}

	/**
	 * Get a URL to insert into the document
	 */
	insert_image()
	{
		const image_selected = (event) =>
		{
			let filenames = event.target.value ?? [];
			event.target.remove();
			filenames.forEach((filename) =>
			{
				// Collabora server probably doesn't have access to file, so share it
				// It needs access, but only to fetch the file so expire tomorrow.
				// Collabora will fail (hang) if share disappears while the document is open
				let expires = new Date();
				expires.setUTCDate(expires.getUTCDate()+1);
				this.egw.request('EGroupware\\Api\\Sharing::ajax_create',
					['collabora', filename, false, false, {share_expires: formatDate(expires, {dateFormat: 'Y-m-d'})}])
					.then((value) =>
					{
						// Tell Collabora about it - add '/' to the end to avoid redirect by WebDAV server
						// (WebDAV/Server.php line 247
						this.WOPIPostMessage('Action_InsertGraphic', {url:value.share_link+'/'});
					});
			});
		};
		let attrs = {
			mode: 'open',
			open: true,
			title: this.egw.lang('Insert'),
			buttonLabel: this.egw.lang('Insert'),
			mime: 'image/'
		};
		const select = <Et2VfsSelectDialog><unknown>loadWebComponent('et2-vfs-select-dialog', attrs, this.et2);
		select.show();
		select.addEventListener("change", image_selected);
	}

	/**
	 * Insert (paste) some text into the document
	 */
	insert_text(text, mimetype = "text/plain;charset=utf-8")
	{
		console.log(text, mimetype);
		this.WOPIPostMessage(
			"Action_Paste",
			{Mimetype: mimetype, Data: text}
		);
	}

	/**
	 * Share the current file (via mail)
	 *
	 * @returns {Boolean}
	 */
	share()
	{
		let path = this.et2.getArrayMgr('content').getEntry('path');
		// Borrows filemanager's _mail_link_callback implementation, but runs it against OUR "this"
		// (via .call) so it reports as this app (collabora), not filemanager - same as the original
		// egw.json(..., callback, context=this, ...) did.
		egw.request('EGroupware\\collabora\\Ui::ajax_share_link', ['mail_collabora', path])
			.then(data => (<collaboraFilemanagerAPP><unknown>app.filemanager)._mail_link_callback.call(this, data));
		return true;
	}

	/**
	 * Uploading a support key file (insted of opening and pasting it into the field)
	 *
	 * @param ev
	 */
	supportKeyUpload(ev)
	{
		const parent = ev.target.parentNode;
		const file = document.createElement('input');
		file.type = 'file';
		file.accept = '.key';
		file.style.display = 'none';
		parent.appendChild(file);
		file.addEventListener('change', (e) =>
		{
			if (file.files.length)
			{
				const reader = new FileReader();
				reader.onload = (evt) =>
				{
					parent.getRoot().setValueById('newsettings[support_key]', evt.target.result);
					parent.removeChild(file);
				}
				reader.readAsText(file.files[0]);
			}
		});
		file.click();
		return false;
	}

}
app.classes.collabora = collaboraAPP;