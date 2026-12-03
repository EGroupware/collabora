<?php

namespace EGroupware\Collabora\Wopi;

use EGroupware\Api\Config;
use EGroupware\Api\DateTime;
use EGroupware\Api\Egw;
use EGroupware\Api\Framework;
use EGroupware\Api\Preferences;
use EGroupware\Api\Sharing;
use EGroupware\Api\Vfs;
use EGroupware\Collabora\Bo;
use EGroupware\Collabora\Wopi;

/**
 * Settings endpoint
 *
 * @see https://sdk.collaboraonline.com/docs/advanced_integration.html?highlight=browser#setup-settings-iframe
 */
class Settings
{
	const settings = ['autotextFile', 'wordbookFile', 'BrowserSettingsFile'];

	/**
	 * Sub-directories of a settings directory Collabora may write to
	 */
	const SETTING_DIRECTORIES = ['autotext', 'wordbook', 'xcu', 'browsersetting', 'viewsetting', 'themes', 'extensions', 'spif',
		'serverprivateinfo'];

	/**
	 * Sub-directories only an admin may read, and only in the systemconfig directory
	 *
	 * serverprivateinfo holds the credentials of the electronic signature service, which Collabora's admin
	 * settings page edits.  Everyone who opens a document gets a token for the settings endpoint, so without
	 * this anyone could read them.  Such a file is never handed out as a share link, only through this endpoint.
	 */
	const ADMIN_ONLY_SETTINGS = ['serverprivateinfo'];

	/**
	 * Process a request to the settings endpoint
	 *
	 * Collabora's settings page does not call us itself: Collabora calls us with the token of the user of the page,
	 * also to fetch a file for that page.  So what a request may do depends on the user of its token, never on
	 * where it comes from.
	 *
	 * @return Array Map of information as response to the request
	 */
	public function process()
	{
		if($_SERVER['REQUEST_METHOD'] == 'GET' && $_GET['type'] && $_GET['fileId'] == -1)
		{
			return $this->fetch();
		}
		elseif($_SERVER['REQUEST_METHOD'] == 'GET' && $_GET['fileId'] && !is_numeric($_GET['fileId']))
		{
			return $this->read();
		}
		elseif($_SERVER['REQUEST_METHOD'] == 'POST' && $_REQUEST['fileId'] && !is_numeric($_REQUEST['fileId']))
		{
			return $this->upload();
		}
		elseif($_SERVER['REQUEST_METHOD'] == 'DELETE')
		{
			return $this->delete();
		}
	}

	/**
	 * Is the user of the request an admin
	 */
	protected function isAdmin() : bool
	{
		return !empty($GLOBALS['egw_info']['user']['apps']['admin']);
	}

	/**
	 * May the user of the request read the files of a setting
	 *
	 * @param string $setting_name one of self::SETTING_DIRECTORIES
	 */
	protected function mayRead(string $setting_name) : bool
	{
		return !in_array($setting_name, self::ADMIN_ONLY_SETTINGS, true) || $this->isAdmin();
	}

	/**
	 * May the user of the request change the files of a config type
	 *
	 * The systemconfig files are used for everyone, so only an admin may change them, whatever rights the
	 * settings directory gives in the VFS.
	 *
	 * @param string $type 'userconfig' or 'systemconfig'
	 */
	protected function mayWrite(string $type) : bool
	{
		return $type !== 'systemconfig' || $this->isAdmin();
	}

	/**
	 * Refuse a request with a status and the reason in Collabora's error header
	 */
	protected function refuse(int $status, string $reason) : void
	{
		http_response_code($status);
		header('X-WOPI-ServerError: ' . $reason);
	}

	protected function fetch()
	{
		// userconfig or systemconfig
		$type = $_GET['type'];
		$path = $this->getSettingsPath($type);

		$response = ['kind'     => $type == 'systemconfig' ? 'shared' : 'user',
					 'autotext' => [], 'xcu' => [], 'browsersetting' => []
		];
		// no (valid) settings directory: nothing to offer, and do not search the whole VFS
		if(!$path || !Vfs::is_dir($path))
		{
			return $response;
		}

		// Get files
		$files = Vfs::find($path, ['type' => 'f',]);
		foreach($files as $file)
		{
			$setting = str_replace($path, '', Vfs::dirname($file));
			if(!$setting)
			{
				continue;
			}
			$setting = substr($setting, 1);
			if(!$this->mayRead($setting) || in_array($setting, self::ADMIN_ONLY_SETTINGS, true) && $type !== 'systemconfig')
			{
				continue;
			}
			if(empty($response[$setting]))
			{
				$response[$setting] = [];
			}
			$response[$setting][] = $this->getFileInfo($file);
		}
		return $response;
	}

	/**
	 * Send the content of a setting file, the link fetch() gives for an admin-only setting
	 *
	 * @return null the content is sent directly
	 */
	protected function read()
	{
		list(, , $type, $setting_name, $file_name) = explode('/', $_GET['fileId']);
		$path = $this->getSettingPath($type, $setting_name, $file_name);
		if(!$path)
		{
			$this->refuse(400, 'Invalid setting');
			return null;
		}
		if(!$this->mayRead($setting_name))
		{
			$this->refuse(403, 'Not allowed');
			return null;
		}
		if(!Vfs::is_readable($path) || ($content = file_get_contents(Vfs::PREFIX . $path)) === false)
		{
			$this->refuse(404, 'No such setting');
			return null;
		}
		if(!headers_sent())
		{
			header('Content-Type: application/octet-stream');
			header('Content-Length: ' . strlen($content));
		}
		echo $content;
		return null;
	}

	protected function upload()
	{
		list(, , $type, $setting_name, $file_name) = explode('/', $_REQUEST['fileId']);
		$path = $this->getSettingPath($type, $setting_name, $file_name);
		if(!$path)
		{
			http_response_code(400);
			header('X-WOPI-ServerError: Invalid setting');
			return;
		}
		if(!$this->mayWrite($type))
		{
			$this->refuse(403, 'Only an admin may change the shared settings');
			return;
		}
		$response = [
			'status'   => 'failure',
			'filename' => $file_name
		];
		$new_dirs = [];
		for($dir = Vfs::dirname($path); $dir && $dir !== '/' && !Vfs::is_dir($dir); $dir = Vfs::dirname($dir))
		{
			array_unshift($new_dirs, $dir);
		}
		if(!$new_dirs || Vfs::mkdir(Vfs::dirname($path), null, STREAM_MKDIR_RECURSIVE))
		{
			$content = fopen('php://input', 'r');
			if(False === file_put_contents(Vfs::PREFIX . $path, $content, 0))
			{
				http_response_code(500);
				header('X-WOPI-ServerError: Unable to write file');
				return;
			}
			static::withoutWorldWrite(array_merge($new_dirs, [$path]));
			$response['status'] = 'success';
			$response['details'] = $this->getFileInfo($path);
		}

		return $response;
	}

	/**
	 * Take the world-write bit off files and directories we created
	 *
	 * The VFS gives a new file the mode of its directory and a new directory the mode of its parent, so a
	 * settings directory somebody made world-writable would hand that on to every file and sub-directory
	 * uploaded into it.  Anybody could then replace the dictionaries and settings Collabora loads for everyone.
	 * Directories belong to the owner of their parent (root), so changing them needs root rights.
	 *
	 * @param string[] $paths VFS paths of the directories and the file just created
	 */
	protected static function withoutWorldWrite(array $paths)
	{
		$was_root = Vfs::$is_root;
		try
		{
			foreach($paths as $path)
			{
				$mode = Vfs::stat($path)['mode'] ?? 0;
				if($mode & 0002)
				{
					Vfs::$is_root = $was_root || is_dir(Vfs::PREFIX . $path);
					Vfs::chmod($path, $mode & 0777 & ~0002);
				}
			}
		}
		finally
		{
			Vfs::$is_root = $was_root;
		}
	}

	/**
	 * Make sure the user has a Collabora view settings file, creating an empty one if there is none
	 *
	 * Collabora only uses the signing certificate it is given as UserPrivateInfo for users who have such a file,
	 * which the settings page does not create until something is stored in it.  The file holds no values, so
	 * whatever the user sets later is stored in it as usual.
	 *
	 * @return bool true if there is a file now
	 */
	public function ensureViewSetting() : bool
	{
		$path = $this->getSettingPath('userconfig', 'viewsetting', 'viewsetting.json');
		if(!$path)
		{
			return false;
		}
		$dir = Vfs::dirname($path);
		if(Vfs::is_dir($dir) && Vfs::find($dir, ['type' => 'f']))
		{
			return true;
		}
		$new_dirs = [];
		for($parent = $dir; $parent && $parent !== '/' && !Vfs::is_dir($parent); $parent = Vfs::dirname($parent))
		{
			array_unshift($new_dirs, $parent);
		}
		if($new_dirs && !Vfs::mkdir($dir, null, STREAM_MKDIR_RECURSIVE))
		{
			return false;
		}
		$keys = ['aiImageModel', 'aiImageProviderAPIKey', 'aiImageProviderURL', 'aiImageSize', 'aiProviderAPIKey',
			'aiProviderModel', 'aiProviderURL', 'aiRequestTimeout', 'signatureCa', 'signatureCert', 'signatureKey', 'zoteroAPIKey'];
		if(False === file_put_contents(Vfs::PREFIX . $path, json_encode(array_fill_keys($keys, ''))))
		{
			return false;
		}
		static::withoutWorldWrite(array_merge($new_dirs, [$path]));
		return true;
	}

	/**
	 * Does the current user have Collabora's "Compact layout" interface setting switched on?
	 *
	 * Collabora stores its interface settings, from its settings page as well as the toggle in the editor,
	 * in the browsersetting.json file of the user's settings directory.  Without that file or the value,
	 * the editor uses the tabbed layout.
	 *
	 * @return bool true for the compact layout (toolbar and menu), false for the tabbed one
	 */
	public function isCompactMode() : bool
	{
		$path = $this->getSettingPath('userconfig', 'browsersetting', 'browsersetting.json');
		if(!$path || !Vfs::file_exists($path))
		{
			return false;
		}
		$settings = json_decode(file_get_contents(Vfs::PREFIX . $path), true);

		return filter_var($settings['compactMode'] ?? false, FILTER_VALIDATE_BOOLEAN);
	}

	protected function delete()
	{
		list(, , $type, $setting_name, $file_name) = explode('/', $_REQUEST['fileId']);
		$path = $this->getSettingPath($type, $setting_name, $file_name);
		if(!$path)
		{
			http_response_code(400);
			header('X-WOPI-ServerError: Invalid setting');
			return;
		}
		if(!$this->mayWrite($type))
		{
			$this->refuse(403, 'Only an admin may change the shared settings');
			return;
		}
		if(!Vfs::file_exists($path) || !Vfs::unlink($path))
		{
			http_response_code(500);
			header('X-WOPI-ServerError: Unable to delete file');
			return;
		}
		// the directory's time is how a deleted file reaches getStamp(), no remaining file shows it
		Vfs::touch(Vfs::dirname($path));
		return [
			'status'  => 'success',
			'message' => lang("%1 deleted", $file_name)
		];
	}

	/**
	 * Get the VFS path of a setting file from the parts of a client supplied fileId
	 *
	 * The parts are untrusted: only a known setting type and sub-directory are accepted, and the file name
	 * can not point anywhere but into that sub-directory.  An admin-only setting is only accepted in the
	 * systemconfig directory.
	 *
	 * @param string $type 'userconfig' or 'systemconfig'
	 * @param string $setting_name one of self::SETTING_DIRECTORIES
	 * @param string $file_name name of the file in that directory
	 * @return string|null null if any part is not acceptable
	 */
	protected function getSettingPath($type, $setting_name, $file_name)
	{
		$settings_path = $this->getSettingsPath($type);
		if(!$settings_path || !in_array($setting_name, self::SETTING_DIRECTORIES, true) ||
			in_array($setting_name, self::ADMIN_ONLY_SETTINGS, true) && $type !== 'systemconfig' ||
			$file_name === null || $file_name === '' || $file_name === '.' || $file_name === '..')
		{
			return null;
		}
		return $settings_path . '/' . $setting_name . '/' . $file_name;
	}

	/**
	 * Link and time of a setting file, as fetch() lists it
	 *
	 * A file of an admin-only setting links to read() with the token of the request, so it can only be read
	 * by whoever may read it: any other file links to a share, which anyone with the link can download.
	 *
	 * @param string $file VFS path of the file
	 * @return array with uri and stamp
	 */
	protected function getFileInfo($file)
	{
		$mtime = new DateTime(filemtime(Vfs::PREFIX . $file), DateTime::$server_timezone);
		$mtime->setTimezone(new \DateTimeZone('UTC'));
		$setting_name = Vfs::basename(Vfs::dirname($file));
		if(in_array($setting_name, self::ADMIN_ONLY_SETTINGS, true))
		{
			$uri = Framework::getUrl(Framework::link('/collabora/index.php/wopi/settings', [
				'type'         => 'systemconfig',
				'fileId'       => '/settings/systemconfig/' . $setting_name . '/' . Vfs::basename($file),
				'file_name'    => Vfs::basename($file),
				'access_token' => $_GET['access_token'],
			]));
		}
		else
		{
			$token = Bo::get_token($file);
			$uri = Vfs\Sharing::share2link($token['token']) . '?access_token=' . $_GET['access_token'] . '&file_name=' . urlencode(Vfs::basename($file));
		}
		return [
			'uri'   => $uri,
			'stamp' => $mtime->format(Files::DATE_FORMAT)
		];
	}

	/**
	 * Time of the last change in a settings directory, in the format Collabora expects as stamp
	 *
	 * Collabora downloads the settings again when the stamp is newer than the one it has.  Directories are
	 * included, as their time changes when a file is deleted, which no remaining file can show.
	 *
	 * @param string $type 'userconfig' or 'systemconfig'
	 * @return string
	 */
	public function getStamp($type)
	{
		$newest = 0;
		$path = $this->getSettingsPath($type);
		if($path && Vfs::is_dir($path))
		{
			foreach(array_merge([$path], Vfs::find($path)) as $file)
			{
				$newest = max($newest, (int)(Vfs::stat($file)['mtime'] ?? 0));
			}
		}
		// never 0, that is not a time to DateTime
		$stamp = new DateTime($newest ?: 1, DateTime::$server_timezone);
		$stamp->setTimezone(new \DateTimeZone('UTC'));
		return $stamp->format(Files::DATE_FORMAT);
	}

	public function getSettingsPath($type)
	{
		$path = [];
		switch($type)
		{
			case 'userconfig':
				// get_home_dir() can legitimately be the bare '/' (eg. no real current-user context,
				// such as during account creation via setup/admin-cli) - concat() avoids a resulting "//"
				return Vfs::concat(Vfs::get_home_dir(), '.config/collabora');
				break;
			case 'systemconfig':
				$config = (new Config('collabora'))->read_repository();
				return ($config['settings_directory'][0] ?? '');
				break;
		}
		return $path;
	}
}